# neurocad_dev/back/social/providers.py

"""Supported social login providers.

Everything here is data: endpoints, scopes, how to read the profile. The
generic async code lives in :mod:`neurocad_dev.back.social.oauth`, so adding a
provider is usually a few lines in :data:`PROVIDERS`.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from neurocad_dev.back.errors import ValidationFailed

__all__ = ["ProviderSpec", "SocialProvider", "PROVIDERS", "provider_spec", "PROVIDER_TITLES"]


class ProfileFormat:
    JSON = "json"  # userinfo returns a JSON object
    JWT = "jwt"  # userinfo returns a JWT we decode locally


class AuthHeader:
    BEARER = "bearer"
    OIDC = "OAuth"  # Yandex: "Authorization: OAuth <token>"
    VK = "vk_query"  # VK ID: access_token as a query parameter


@dataclass(frozen=True, slots=True)
class ProviderSpec:
    name: str
    title: str
    authorize_url: str
    token_url: str
    userinfo_url: str
    scope: str = ""
    pkce: bool = False
    profile_format: str = ProfileFormat.JSON
    auth_header: str = AuthHeader.BEARER
    id_field: str = "sub"
    email_fields: tuple[str, ...] = ("email",)
    name_fields: tuple[str, ...] = ("name",)
    extra_authorize: dict[str, str] = field(default_factory=dict)
    uses_nonce: bool = False
    oidc_discovery: str = ""
    issuer: str = ""
    needs_device_id: bool = False
    """VK ID returns ``device_id`` next to the code and needs it on exchange."""
    discovery_url: str = ""
    docs: str = ""
    env_enabled: str = ""

    def __post_init__(self) -> None:
        # ``discovery_url`` is an admin setting; Yandex/VK/Mail have no OIDC
        # discovery, so asking for it should yield None instead of crashing.
        if not self.discovery_url:
            object.__setattr__(self, "discovery_url", self.oidc_discovery)
        if not self.env_enabled:
            object.__setattr__(self, "env_enabled", f"{self.name.upper()}_LOGIN_ENABLED")


PROVIDERS: dict[str, ProviderSpec] = {
    "yandex": ProviderSpec(
        name="yandex",
        title="Яндекс",
        authorize_url="https://oauth.yandex.ru/authorize",
        token_url="https://oauth.yandex.ru/token",
        userinfo_url="https://login.yandex.ru/info?format=json",
        scope="login:email login:info",
        auth_header=AuthHeader.OIDC,
        id_field="id",
        email_fields=("default_email", "email"),
        name_fields=("real_name", "first_name", "display_name", "login"),
        docs="https://yandex.ru/dev/id/doc/ru/register-client",
    ),
    "vk": ProviderSpec(
        name="vk",
        title="VK ID",
        authorize_url="https://id.vk.ru/authorize",
        token_url="https://id.vk.ru/oauth2/auth",
        userinfo_url="https://id.vk.ru/oauth2/user_info",
        scope="email",
        pkce=True,
        auth_header=AuthHeader.VK,
        id_field="user_id",
        email_fields=("email",),
        name_fields=("first_name",),
        needs_device_id=True,
        docs="https://id.vk.ru/about/business/go/docs/ru/vkid/latest/vk-id/connection/start-integration/how-auth-works/auth-flow-web",
    ),
    "sber": ProviderSpec(
        name="sber",
        title="Сбер ID",
        authorize_url="https://online.sberbank.ru/CSAFront/oidc/sberbank_id/authorize.do",
        token_url="https://api.sberbank.ru/ru/prod/tokens/v2/oidc",
        userinfo_url="https://api.sberbank.ru/ru/prod/sberbankid/v2.1/userinfo",
        scope="openid email name",
        uses_nonce=True,
        oidc_discovery="https://api.sberbank.ru/ru/prod/oidc/.well-known/openid-configuration",
        issuer="https://api.sberbank.ru",
        email_fields=("email",),
        name_fields=("name", "given_name"),
        docs="https://developers.sber.ru/docs/ru/sberid/service/overview",
    ),
    "mail": ProviderSpec(
        name="mail",
        title="Mail.ru",
        authorize_url="https://oauth.mail.ru/login",
        token_url="https://oauth.mail.ru/token",
        userinfo_url="https://oauth.mail.ru/userinfo",
        scope="userinfo",
        # Mail.ru renamed its id field over the years; accept them all.
        id_field="sub",
        email_fields=("email",),
        name_fields=("name", "nickname", "first_name"),
        docs="https://o2.mail.ru/docs/api/oauth",
    ),
    "max": ProviderSpec(
        name="max",
        title="MAX",
        # MAX has no public OAuth server: sign-in happens inside the MAX mini
        # app, which hands us signed initData (validated on our side).
        authorize_url="",
        token_url="",
        userinfo_url="",
        profile_format=ProfileFormat.JSON,
        id_field="user_id",
        email_fields=(),
        name_fields=("name", "first_name"),
        docs="https://dev.max.ru/docs",
    ),
}

PROVIDER_TITLES = {name: spec.title for name, spec in PROVIDERS.items()}

_MISSING_EMAIL = "Провайдер не передал email. Разрешите доступ к email и попробуйте снова."


class ProfileReader:
    """Normalises provider-specific profile payloads to ``(subject, email, name)``."""

    _MAIL_ID_FIELDS = ("sub", "id", "user_id", "client_id")

    def __init__(self, spec: ProviderSpec) -> None:
        self.spec = spec

    def read(self, data: dict[str, object]) -> tuple[str, str | None, str | None]:
        if self.spec.profile_format == ProfileFormat.JWT:
            # Yandex JWT, but any OIDC userinfo JSON works too.
            data = data.get("claims", data) if isinstance(data.get("claims"), dict) else data

        if self.spec.name == "vk":
            # {"user": {...}} wrapper or a flat payload
            nested = data.get("user")
            if isinstance(nested, dict):
                data = nested
        if self.spec.name == "mail":
            for key in self._MAIL_ID_FIELDS:
                if data.get(key):
                    break
            else:
                raise ValidationFailed("Mail.ru не вернул идентификатор",
                                       code="provider_missing_id")

        subject = self._subject(data)
        if not subject:
            raise ValidationFailed(f"Провайдер не вернул идентификатор пользователя ({self.spec.name})",
                                   code="provider_missing_id")
        email = self._email(data)
        if not email:
            raise ValidationFailed(_MISSING_EMAIL, code="provider_missing_email")
        return subject, email, self._name(data)

    def _subject(self, data: dict[str, object]) -> str | None:
        if self.spec.name == "mail":
            for key in self._MAIL_ID_FIELDS:
                value = data.get(key)
                if value:
                    return str(value)
            return None
        value = data.get(self.spec.id_field)
        return str(value) if value else None

    def _email(self, data: dict[str, object]) -> str | None:
        for key in self.spec.email_fields:
            value = data.get(key)
            if isinstance(value, str) and "@" in value:
                return value.strip().lower()
        return None

    def _name(self, data: dict[str, object]) -> str | None:
        for key in self.spec.name_fields:
            value = data.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()[:120]
        return None


def provider_spec(name: str) -> ProviderSpec:
    spec = PROVIDERS.get((name or "").strip().lower())
    if spec is None:
        raise ValidationFailed("Неизвестный провайдер", code="unknown_provider")
    return spec


@dataclass(slots=True)
class SocialProvider:
    """A provider with its stored client credentials and email allow-lists."""

    spec: ProviderSpec
    client_id: str = ""
    client_secret: str = ""
    scope: str = ""
    authorize_url: str = ""
    token_url: str = ""
    userinfo_url: str = ""
    discovery_url: str = ""
    allowed_emails: list[str] = field(default_factory=list)
    allowed_domains: list[str] = field(default_factory=list)

    @property
    def name(self) -> str:
        return self.spec.name

    @property
    def title(self) -> str:
        return self.spec.title

    @property
    def configured(self) -> bool:
        if self.spec.name == "max":  # MAX uses the bot token, not client_id/secret
            return True
        return bool(self.client_id)

    @property
    def reader(self) -> ProfileReader:
        return ProfileReader(self.spec)

    def email_allowed(self, email: str) -> bool:
        """Social sign-in can be limited to a domain or an explicit list."""
        if not self.allowed_emails and not self.allowed_domains:
            return True
        email = email.lower()
        if email in self.allowed_emails:
            return True
        domain = email.rsplit("@", 1)[-1]
        return any(domain == d or domain.endswith("." + d) for d in self.allowed_domains)

    def public_config(self) -> dict[str, object]:
        return {
            "provider": self.name,
            "title": self.title,
            "kind": "miniapp" if self.spec.name == "max" else "oauth",
        }
