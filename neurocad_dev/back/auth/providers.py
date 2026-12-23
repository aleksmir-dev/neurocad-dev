# neurocad_dev/back/auth/providers.py

"""Registry of authentication methods — the extension point for custom logins.

Built-in methods are login/password. A project adds more without touching
the library: its module registers a provider when it is imported and the auth
mechanism picks it up (e.g. the module «Вход через партнёров» registers Yandex,
VK ID, Сбер ID, Mail.ru and MAX).

    # app/core/intranet/module.py
    from neurocad_dev.back.auth.providers import AuthProvider, register_provider

    class IntranetLogin(AuthProvider):
        name = "intranet"
        title = "Вход по домену"
        kind = "password"
        fields = [{"name": "login", "label": "Логин"}, {"name": "password", "label": "Пароль", "type": "password"}]

        async def authenticate(self, context, payload):
            login = (payload.get("login") or "").strip()
            ticket = await ldap_check(login, payload.get("password") or "")
            if not ticket:
                return None
            return AuthIdentity(subject=login, email=f"{login}@corp.ru", display_name=login)

    register_provider(IntranetLogin())

The auth service asks every provider that is enabled and understands the
request, in priority order, and the first identity wins. A provider decides
about *identity*; sessions, cookies, role rights and linking to a user stay in
one place (:class:`~neurocad_dev.back.auth.service.AuthService`).

What a provider may declare:

* ``name``, ``title``, ``description``, ``icon`` — shown on the login page;
* ``kind`` — ``"password"`` (its own form: fields) or ``"oauth"`` (a button
  that redirects to ``start_url``); the library renders it accordingly;
* ``enabled()`` — whether to offer it at all (e.g. config present);
* ``authenticate(context, payload)`` — async, returns :class:`AuthIdentity`
  (or ``None`` when the credentials are wrong) or raises
  :class:`~neurocad_dev.back.errors.AuthError` with a message for the user;
* ``after_login(user, identity, session)`` — optional, called after a
  successful sign-in inside the same transaction (mirroring, audit).
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from neurocad_dev.back.errors import Conflict, ValidationFailed

__all__ = [
    "AuthIdentity",
    "AuthProvider",
    "AuthRequest",
    "ProviderRegistry",
    "get_registry",
    "register_provider",
    "unregister_provider",
]

logger = logging.getLogger("neurocad_dev.auth.providers")


@dataclass(frozen=True, slots=True)
class AuthRequest:
    """Read-only context handed to a provider."""

    ip: str | None = None
    user_agent: str | None = None
    #: provider-specific parameters the client sent alongside credentials
    options: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class AuthIdentity:
    """What a provider proved: who the user is.

    ``subject`` is the stable id inside that provider (login, uid, domain id).
    ``email`` is optional: without it the library cannot match the identity to
    an existing account, and creates a new one only if ``subject`` is enough.
    """

    subject: str
    email: str | None = None
    display_name: str | None = None
    #: extra claims the provider wants stored with the linked account
    claims: dict[str, Any] = field(default_factory=dict)


class AuthProvider:
    """Base class for an authentication method.

    Subclass it (or any object with the same attributes) and register it: the
    defaults let the simplest provider be a five-line class. Attributes are
    plain class-level values, so a provider needs no constructor.
    """

    #: stable identifier, lowercase, used in URLs and stored on linked accounts
    name: str = ""
    #: human title on the login page
    title: str = ""
    description: str = ""
    #: ``"password"`` — form with fields; ``"oauth"`` — button to an external page;
    #: ``"miniapp"`` — sign-in inside a mini app (initData from ``window.WebApp``)
    kind: str = "password"
    #: for ``kind="password"``: inputs the login form renders
    fields: list[dict[str, Any]] = []
    #: for ``kind="oauth"``: where the button sends the browser
    start_url: str | None = None
    #: lower number = offered earlier; built-ins use 100+
    priority: int = 50
    #: shown only to the client: no secrets here
    public_options: dict[str, Any] = {}

    def enabled(self) -> bool:
        """Override to hide the provider when it is not configured."""
        return True

    async def enabled_in(self, session: Any) -> bool:
        """Async check with a DB session (module settings live in the DB).

        A provider whose configuration is stored per-project (module settings,
        integrations) overrides this instead of :meth:`enabled`: the sync
        ``enabled()`` cannot read the database. Defaults to ``enabled()``.
        """
        return bool(self.enabled())

    def describe(self) -> dict[str, Any]:
        """JSON the login page gets from ``/auth/config``."""
        return {
            "name": self.name,
            "title": self.title or self.name,
            "description": self.description,
            "kind": self.kind,
            "fields": list(self.fields),
            "start_url": self.start_url,
            **({"options": self.public_options} if self.public_options else {}),
        }

    async def authenticate(
        self, context: AuthRequest, payload: dict[str, Any]
    ) -> AuthIdentity | None:
        """Return an identity, or ``None`` when the credentials are wrong."""
        raise NotImplementedError

    async def after_login(
        self,
        user: Any,
        identity: AuthIdentity,
        session: Any,
    ) -> None:
        """Called after a successful sign-in, once the account is linked.

        Runs inside the login transaction, before the session is committed, so
        the provider may write to the database and either write is saved or both
        are rolled back — e.g. mirror ``user.id`` into its own table in a
        corporate MySQL, or record who signed in from where.

        ``user`` is the :class:`~neurocad_dev.back.auth.models.User` row (use
        ``user.id``), ``identity`` is what :meth:`authenticate` returned,
        ``session`` is the SQLAlchemy ``AsyncSession`` of the request.

        A provider that raises here fails the whole login: the user gets an
        error and no half-made account is left behind.
        """
        return None



class ProviderRegistry:
    """Ordered registry of providers. One per process; modules register into it."""

    def __init__(self) -> None:
        self._providers: dict[str, AuthProvider] = {}
        self._listeners: list[Callable[[AuthProvider], None]] = []

    # ---- registration ------------------------------------------------

    def add(self, provider: AuthProvider) -> AuthProvider:
        if not provider.name:
            raise ValidationFailed("У провайдера нет name", code="invalid_provider")
        if provider.name in self._providers and not isinstance(provider, type(self._providers[provider.name])):
            raise Conflict(
                f"Провайдер входа '{provider.name}' уже зарегистрирован",
                code="provider_exists",
            )
        self._providers[provider.name] = provider
        logger.info("auth provider registered: %s (%s)", provider.name, type(provider).__name__)
        for listener in list(self._listeners):
            listener(provider)
        return provider

    def remove(self, name: str) -> None:
        self._providers.pop(name, None)

    def clear(self) -> None:
        self._providers.clear()

    def on_register(self, listener: Callable[[AuthProvider], None]) -> None:
        """Subscribe to new providers (the library uses it to warn about clashes)."""
        self._listeners.append(listener)

    # ---- reading -----------------------------------------------------

    def get(self, name: str) -> AuthProvider | None:
        return self._providers.get(name)

    def all(self) -> list[AuthProvider]:
        return sorted(self._providers.values(), key=lambda p: (p.priority, p.name))

    def enabled(self) -> list[AuthProvider]:
        out: list[AuthProvider] = []
        for provider in self.all():
            try:
                if provider.enabled():
                    out.append(provider)
            except Exception as exc:  # a broken provider must not break the login page
                logger.warning("provider %s.enabled() failed: %s", provider.name, exc)
        return out

    async def enabled_async(self, session: Any) -> list[AuthProvider]:
        """Like :meth:`enabled`, but lets a provider check the database."""
        out: list[AuthProvider] = []
        for provider in self.all():
            try:
                if await provider.enabled_in(session):
                    out.append(provider)
            except Exception as exc:  # a broken provider must not break the login page
                logger.warning("provider %s.enabled_in() failed: %s", provider.name, exc)
        return out


_registry = ProviderRegistry()


def get_registry() -> ProviderRegistry:
    return _registry


def register_provider(provider: AuthProvider) -> AuthProvider:
    """Register an auth method. Call it from module import — idempotent by name."""
    return _registry.add(provider)


def unregister_provider(name: str) -> None:
    """Mostly for tests: forget a provider."""
    _registry.remove(name)
