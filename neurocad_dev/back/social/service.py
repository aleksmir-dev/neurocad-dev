# neurocad_dev/back/social/service.py

"""Sign-in through social providers: link a provider account to our user.

Rules (no account enumeration, no silent takeover):

* a known ``(provider, subject)`` — the linked user signs in;
* an unknown provider account whose email belongs to an existing user —
  the identity is linked to that user **only** when the provider vouches for
  that email (every provider here does);
* otherwise a new account is created: random username, verified email
  (the provider already confirmed it), no password.

A social user without a password may gain one later through "reset password".
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import secrets
from datetime import timedelta
from typing import Any
from urllib.parse import parse_qsl

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import Identity, OAuthState, Profile, User
from neurocad_dev.back.auth.service import AuthService, SessionInfo
from neurocad_dev.back.auth.utils import as_utc, normalise_email, utcnow
from neurocad_dev.back.errors import AuthError, Conflict, ForbiddenAction, ValidationFailed
from neurocad_dev.back.social.providers import SocialProvider, provider_spec
from neurocad_dev.back.users.repository import UserRepository

__all__ = ["SocialService", "SocialError", "verify_max_init_data"]

logger = logging.getLogger("neurocad_dev.social")

STATE_TTL_MIN = 10


class SocialError(AuthError):
    code = "social_login_failed"
    status_code = 400


def _generate_username(base: str | None, email: str | None) -> str:
    """Readable, unique-enough stem; the caller retries on a conflict."""
    source = (base or email or "user").split("@")[0]
    cleaned = "".join(ch for ch in source.lower() if ch.isalnum() or ch in "_-")[:20]
    if len(cleaned) < 3:
        cleaned = f"user{cleaned}"
    return f"{cleaned}{secrets.randbelow(9000) + 1000}"[:32]


def verify_max_init_data(init_data: str, bot_token: str, *, max_age_seconds: int = 3600) -> dict[str, Any]:
    """Validate MAX mini app ``initData``.

    MAX signs the payload the same way Telegram WebApp does: drop ``hash``,
    sort the remaining pairs, join with ``\\n`` as ``key=value``, then
    HMAC-SHA256 with ``HMAC_SHA256("WebAppData", bot_token)`` as the key.
    """
    if not init_data or not bot_token:
        raise SocialError("MAX: пустые данные авторизации", code="max_no_init_data")

    pairs = dict(parse_qsl(init_data, keep_blank_values=True, strict_parsing=False))
    received = pairs.pop("hash", "")
    if not received:
        raise SocialError("MAX: нет подписи initData", code="max_bad_signature")

    check_string = "\n".join(f"{key}={pairs[key]}" for key in sorted(pairs))
    secret = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    expected = hmac.new(secret, check_string.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, received.lower()):
        raise SocialError("MAX: подпись не совпала", code="max_bad_signature")

    auth_date = pairs.get("auth_date") or pairs.get("authDate")
    if auth_date:
        try:
            fresh_enough = utcnow().timestamp() - int(auth_date) < max_age_seconds
        except ValueError:
            fresh_enough = False
        if not fresh_enough:
            raise SocialError("MAX: данные устарели, откройте приложение заново", code="max_stale")

    user = pairs.get("user")
    if user:
        try:
            payload = json.loads(user)
        except json.JSONDecodeError as exc:
            raise SocialError("MAX: некорректный user", code="max_bad_user") from exc
        if isinstance(payload, dict):
            return payload
    raise SocialError("MAX: нет данных пользователя", code="max_no_user")


class SocialService:
    """Links provider accounts to users and opens sessions."""

    def __init__(self, auth: AuthService, session: AsyncSession) -> None:
        self.auth = auth
        self.session = session
        self.users = UserRepository(session)
        self.settings = auth.settings

    # ---- pending state ------------------------------------------------

    async def remember(
        self,
        provider: SocialProvider,
        *,
        state: str,
        code_verifier: str | None,
        code_challenge: str | None,
        nonce: str | None,
        next_path: str,
        device_id: str | None = None,
    ) -> None:
        now = utcnow()
        self.session.add(
            OAuthState(
                state=state,
                provider=provider.name,
                code_verifier=code_verifier,
                code_challenge=code_challenge,
                nonce=nonce,
                device_id=device_id,
                next_path=(next_path or "/")[:512],
                created_at=now,
                expires_at=now + timedelta(minutes=STATE_TTL_MIN),
            )
        )
        await self.session.commit()

    async def consume_state(self, provider: str, state: str) -> OAuthState:
        if not state:
            raise SocialError("Отсутствует параметр state", code="oauth_no_state")
        row = await self.session.get(OAuthState, state)
        if row is None or row.provider != provider:
            raise SocialError("Сессия входа не найдена — начните заново", code="oauth_bad_state")
        if as_utc(row.expires_at) < utcnow():
            raise SocialError("Истекло время входа — начните заново", code="oauth_state_expired")
        await self.session.delete(row)
        await self.session.commit()
        return row

    # ---- sign in ------------------------------------------------------

    async def sign_in(
        self,
        provider: SocialProvider,
        *,
        subject: str,
        email: str | None,
        display_name: str | None,
        remember: bool,
        user_agent: str | None,
        ip: str | None,
    ) -> SessionInfo:
        if not provider.email_allowed(email or ""):
            raise ForbiddenAction(
                "Вход через этого провайдера доступен только для сотрудников",
                code="email_not_allowed",
            )

        identity = await self._identity(provider.name, subject)
        user: User | None = None
        if identity is not None:
            user = await self.users.by_id(identity.user_id)
        if user is None and email:
            existing = await self.users.by_email(normalise_email(email))
            if existing is not None and await self._identity_for(provider.name, existing.id) is None:
                user = existing

        if user is None:
            user = await self._create_user(email, display_name)
            created = True
        else:
            created = False
            if not user.is_active:
                raise ForbiddenAction("Аккаунт заблокирован. Обратитесь к администратору.")

        await self._link(provider.name, user, subject, email, display_name)
        user.last_login_at = utcnow()
        info = await self.auth.start_session(
            user,
            remember=remember,
            user_agent=user_agent,
            ip=ip,
            provider=provider.name,
        )
        await self.session.commit()
        logger.info("social login %s -> user %s (created=%s)", provider.name, user.id, created)
        return info

    # ---- helpers ------------------------------------------------------

    async def _identity(self, provider: str, subject: str) -> Identity | None:
        stmt = select(Identity).where(Identity.provider == provider, Identity.subject == subject)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def _identity_for(self, provider: str, user_id: int) -> Identity | None:
        stmt = select(Identity).where(Identity.provider == provider, Identity.user_id == user_id)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def _link(
        self,
        provider: str,
        user: User,
        subject: str,
        email: str | None,
        display_name: str | None,
    ) -> None:
        identity = await self._identity(provider, subject)
        if identity is None:
            identity = Identity(user_id=user.id, provider=provider, subject=subject)
            self.session.add(identity)
        identity.email = (email or "").lower() or None
        identity.display_name = display_name
        identity.last_login_at = utcnow()
        await self.session.flush()

    async def _create_user(self, email: str | None, display_name: str | None) -> User:
        if not email:
            raise SocialError(
                "Провайдер не передал email — войти нельзя, обратитесь в поддержку",
                code="provider_missing_email",
            )
        email = normalise_email(email)
        if await self.users.by_email(email) is not None:  # pragma: no cover - race guard
            raise Conflict("Этот email уже используется", code="email_taken")

        user = User(
            email=email,
            username=await self._free_username(display_name, email),
            password_hash=None,
            role="user",
            is_active=True,
            is_verified=True,  # the provider already verified it
        )
        user.profile = Profile(display_name=(display_name or "")[:120] or None)
        self.session.add(user)
        await self.session.flush()
        return user

    async def _free_username(self, base: str | None, email: str) -> str:
        for _ in range(8):
            candidate = _generate_username(base, email)
            if await self.users.by_username(candidate) is None:
                return candidate
        raise ValidationFailed("Не удалось подобрать имя пользователя", code="username_conflict")

    # ---- MAX mini app -------------------------------------------------

    async def sign_in_max(
        self,
        *,
        init_data: str,
        bot_token: str,
        remember: bool,
        user_agent: str | None,
        ip: str | None,
    ) -> SessionInfo:
        payload = verify_max_init_data(init_data, bot_token)
        subject = str(payload.get("id") or payload.get("user_id") or "")
        if not subject:
            raise SocialError("MAX: нет идентификатора пользователя", code="max_no_user")
        display_name = " ".join(
            part for part in (payload.get("first_name"), payload.get("last_name")) if part
        ) or payload.get("name")
        provider = SocialProvider(provider_spec("max"), client_secret=bot_token)
        return await self.sign_in(
            provider,
            subject=subject,
            email=payload.get("email"),
            display_name=display_name,
            remember=remember,
            user_agent=user_agent,
            ip=ip,
        )
