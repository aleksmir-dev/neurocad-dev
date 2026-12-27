# neurocad_dev/back/auth/service.py

"""Authentication: sessions, registration, e-mail confirmation, password reset.

All rules live here (services), routers only translate HTTP.
"""

from __future__ import annotations

import logging

import secrets
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import ActionToken, Identity, Profile, User, UserSession
from neurocad_dev.back.auth.providers import AuthIdentity, AuthProvider, AuthRequest
from neurocad_dev.back.ratelimit import RateLimiter
from neurocad_dev.back.auth.utils import (
    EMAIL_RE,
    USERNAME_RE,
    as_utc,
    hash_token,
    new_token,
    normalise_email,
    normalise_username,
    password_problem,
    utcnow,
)
from neurocad_dev.back.captcha.service import CaptchaService
from neurocad_dev.back.errors import (
    Conflict,
    ForbiddenAction,
    InvalidCredentials,
    NotFound,
    ValidationFailed,
)
from neurocad_dev.back.mail.mailer import Mailer, MailResult, render_reset, render_verification
from neurocad_dev.back.security.passwords import hash_password, needs_rehash, verify_password
from neurocad_dev.back.security.tokens import InvalidToken, create_access_token, decode_access_token
from neurocad_dev.back.settings import AuthSettings
from neurocad_dev.back.settings_store import SettingsStore
logger = logging.getLogger("neurocad_dev.auth")

from neurocad_dev.back.users.repository import UserRepository, user_public

__all__ = ["AuthService", "SessionInfo"]

VERIFY = "verify_email"
RESET = "reset_password"
VERIFY_TTL_MIN = 60 * 24
RESET_TTL_MIN = 60


class SessionInfo:
    """Result of a successful login."""

    def __init__(self, user: User, token: str, sid: str, max_age: int) -> None:
        self.user = user
        self.token = token
        self.sid = sid
        self.max_age = max_age


class AuthService:
    def __init__(
        self,
        settings: AuthSettings,
        session: AsyncSession,
        *,
        captcha: CaptchaService,
        mailer: Mailer,
        limiter: RateLimiter,
        nav_id: int = 0,
        hooks: dict[str, list[Any]] | None = None,
    ) -> None:
        self.settings = settings
        self.session = session
        #: экземпляр webapp, чьи пользователи обслуживаются (0 — корневой)
        self.nav_id = int(nav_id)
        self.users = UserRepository(session, self.nav_id)
        self.captcha = captcha
        self.mailer = mailer
        self.limiter = limiter
        #: хуки проекта: after_register(session, user), after_verify(session, user)
        self.hooks = hooks or {}

    async def _run_hook(self, name: str, user: User) -> None:
        for hook in self.hooks.get(name, []) or []:
            try:
                await hook(self.session, user)
            except Exception as exc:  # noqa: BLE001 — хук не должен ломать вход
                logger.warning("auth hook %s failed: %s", name, exc)

    # ------------------------------------------------------------------
    # settings (DB overrides beat .env — see SettingsStore)
    # ------------------------------------------------------------------

    async def policy(self) -> dict[str, Any]:
        """Effective auth policy for the current request."""
        store = SettingsStore(self.session, self.settings)
        keys = await store.get_many(
            "auth.password_min_length",
            "auth.access_token_minutes",
            "auth.remember_days",
            "auth.email_verification",
        )
        smtp = await store.smtp()
        return {
            "password_min_length": int(keys["auth.password_min_length"] or 8),
            "access_minutes": int(keys["auth.access_token_minutes"] or 60),
            "remember_days": int(keys["auth.remember_days"] or 30),
            # asking for confirmation only makes sense when mail can be sent
            "verification_required": bool(keys["auth.email_verification"]) and smtp.configured,
        }

    # ------------------------------------------------------------------
    # login / logout
    # ------------------------------------------------------------------

    async def login(
        self,
        identifier: str,
        password: str,
        *,
        remember: bool = True,
        user_agent: str | None = None,
        ip: str | None = None,
        captcha_id: str | None = None,
        captcha_answer: str | None = None,
        captcha_token: str | None = None,
    ) -> SessionInfo:
        identifier = identifier.strip()
        self.limiter.check(f"login:{ip}", self.settings.login_rate_limit, self.settings.login_rate_window)
        self.limiter.check(
            f"login:{identifier.lower()}", self.settings.login_rate_limit, self.settings.login_rate_window
        )
        # Капча при входе (как при регистрации): защищает от перебора паролей ботами.
        await self.captcha.verify(
            self.session,
            captcha_id=captcha_id,
            captcha_answer=captcha_answer,
            captcha_token=captcha_token,
            ip=ip,
        )

        user = await self.users.by_identifier(identifier)
        # Social-only accounts have no password: never verify against None.
        if user is None or not user.password_hash or not verify_password(password, user.password_hash):
            if user is not None:
                user.failed_logins = (user.failed_logins or 0) + 1
                await self.session.commit()
            # constant-ish time: hash a dummy password so timing does not reveal the account
            verify_password(password, "scrypt$8$8$1$00$00")
            raise InvalidCredentials("Неверный email или пароль")

        if not user.is_active:
            raise ForbiddenAction("Аккаунт заблокирован. Обратитесь к администратору.")
        if (await self.policy())["verification_required"] and not user.is_verified:
            raise ForbiddenAction(
                "Подтвердите адрес электронной почты — письмо уже отправлено. "
                "Можно запросить новое на странице входа.",
                code="email_not_verified",
            )

        if needs_rehash(user.password_hash):
            user.password_hash = hash_password(password)
        user.failed_logins = 0
        user.last_login_at = utcnow()
        self.limiter.reset(f"login:{identifier.lower()}")

        info = await self.start_session(
            user, remember=remember, user_agent=user_agent, ip=ip, provider="password"
        )
        await self.session.commit()
        return info

    async def start_session(
        self,
        user: User,
        *,
        remember: bool,
        user_agent: str | None,
        ip: str | None,
        provider: str = "password",
    ) -> SessionInfo:
        """Open a server-side session and mint the JWT bound to it.

        Used by password login and by social sign-in; the caller commits.
        """
        policy = await self.policy()
        lifetime = (
            timedelta(days=policy["remember_days"])
            if remember
            else timedelta(minutes=policy["access_minutes"])
        )
        sid = secrets.token_urlsafe(24)
        now = utcnow()
        self.session.add(
            UserSession(
                id=sid,
                user_id=user.id,
                nav_id=self.nav_id,
                user_agent=(user_agent or "")[:255] or None,
                ip=ip,
                provider=provider,
                created_at=now,
                expires_at=now + lifetime,
            )
        )
        token = create_access_token(
            str(user.id),
            self.settings.secret_key,
            sid=sid,
            expires_in=int(lifetime.total_seconds()),
        )
        return SessionInfo(user, token, sid, int(lifetime.total_seconds()))

    async def resolve_token(self, token: str | None) -> User | None:
        """JWT -> active session -> active user. Never raises."""
        if not token:
            return None
        try:
            payload = decode_access_token(token, self.settings.secret_key)
        except InvalidToken:
            return None
        sid = payload.get("sid")
        if not sid:
            return None
        row = await self.session.get(UserSession, sid)
        if row is None or row.revoked_at is not None:
            return None
        if (as_utc(row.expires_at) or utcnow()) < utcnow():
            return None
        user = await self.users.by_id(row.user_id)
        if user is None or not user.is_active:
            return None
        # сессия/пользователь принадлежат своему экземпляру webapp
        if int(getattr(user, "nav_id", 0) or 0) != int(self.nav_id):
            return None
        return user

    async def logout(self, sid: str | None) -> None:
        if not sid:
            return
        row = await self.session.get(UserSession, sid)
        if row is not None and row.revoked_at is None:
            row.revoked_at = utcnow()
            await self.session.commit()

    async def revoke_all(self, user_id: int, *, keep: str | None = None) -> int:
        stmt = select(UserSession).where(
            UserSession.user_id == user_id, UserSession.revoked_at.is_(None)
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        count = 0
        for row in rows:
            if keep and row.id == keep:
                continue
            row.revoked_at = utcnow()
            count += 1
        await self.session.commit()
        return count

    # ------------------------------------------------------------------
    # custom providers (registered by project modules)
    # ------------------------------------------------------------------

    async def login_with_provider(
        self,
        provider: AuthProvider,
        payload: dict[str, Any],
        *,
        remember: bool = True,
        user_agent: str | None = None,
        ip: str | None = None,
    ) -> SessionInfo:
        """Sign in through a provider from :mod:`neurocad_dev.back.auth.providers`.

        The provider only proves *who* the user is; the session, the account
        link and the usual checks (blocked, not verified) stay here, so a custom
        method behaves exactly like password login.
        """
        self.limiter.check(f"login:{ip}", self.settings.login_rate_limit, self.settings.login_rate_window)
        self.limiter.check(
            f"provider:{provider.name}:{((payload.get('login') or payload.get('identifier') or ''))!s}".lower(),
            self.settings.login_rate_limit,
            self.settings.login_rate_window,
        )
        identity = await provider.authenticate(
            AuthRequest(ip=ip, user_agent=user_agent), payload
        )
        if identity is None:
            raise InvalidCredentials(f"Не удалось войти через «{provider.title or provider.name}»")
        if not identity.subject:
            raise ValidationFailed("Провайдер не вернул идентификатор пользователя", code="provider_missing_id")

        user = await self._user_for_identity(provider.name, identity)
        if not user.is_active:
            raise ForbiddenAction("Аккаунт заблокирован. Обратитесь к администратору.")
        if (await self.policy())["verification_required"] and not user.is_verified:
            raise ForbiddenAction(
                "Подтвердите адрес электронной почты — письмо уже отправлено.",
                code="email_not_verified",
            )
        user.failed_logins = 0
        user.last_login_at = utcnow()
        # the provider may mirror the account into its own database: same
        # transaction, so a failure here cancels the login as a whole
        await provider.after_login(user, identity, self.session)
        info = await self.start_session(
            user, remember=remember, user_agent=user_agent, ip=ip, provider=provider.name
        )
        await self.session.commit()
        # the caller serialises the user after commit: load what it reads
        await self.session.refresh(user, attribute_names=["profile", "identities"])
        return info

    async def _user_for_identity(self, provider: str, identity: AuthIdentity) -> User:
        """Find or create the account behind a provider identity.

        A known ``(provider, subject)`` wins; otherwise an account with the same
        e-mail (the provider vouched for it) is reused; otherwise a new account
        is created — passwordless when the provider did not give one.
        """
        link = await self._identity_row(provider, identity.subject)
        if link is not None:
            user = await self.users.by_id(link.user_id)
            if user is not None:
                link.last_login_at = utcnow()
                if identity.email:
                    link.email = identity.email
                return user

        user: User | None = None
        if identity.email:
            user = await self.users.by_email(identity.email)
        if user is None:
            base = identity.display_name or identity.email or identity.subject
            user = User(
                email=identity.email or f"{identity.subject}@{provider}.local",
                username=await self._free_username(base),
                password_hash=None,
                is_active=True,
                # the provider has already verified the identity
                is_verified=identity.email is not None,
            )
            user.profile = Profile(display_name=(identity.display_name or "")[:120] or None)
            self.session.add(user)
            await self.session.flush()

        await self._identity_row(provider, identity.subject, user_id=user.id, email=identity.email)
        return user

    async def _identity_row(
        self, provider: str, subject: str, **values: Any
    ) -> Identity | None:
        """The link between an external identity and our user (created on demand)."""
        stmt = select(Identity).where(Identity.provider == provider, Identity.subject == subject)
        row = (await self.session.execute(stmt)).scalar_one_or_none()
        if row is None and values.get("user_id"):
            row = Identity(provider=provider, subject=subject, user_id=values["user_id"])
            self.session.add(row)
        if row is not None and values.get("email") is not None:
            row.email = values["email"]
        return row

    async def _free_username(self, base: str) -> str:
        stem = "".join(ch for ch in base.lower() if ch.isalnum() or ch in "_-")[:24] or "user"
        candidate, n = stem, 1
        while await self.users.by_username(candidate) is not None:
            n += 1
            candidate = f"{stem}{n}"
        return candidate[:32]

    # ------------------------------------------------------------------
    # registration + verification
    # ------------------------------------------------------------------

    async def register(
        self,
        *,
        email: str,
        username: str,
        password: str,
        display_name: str | None = None,
        captcha_id: str | None = None,
        captcha_answer: str | None = None,
        captcha_token: str | None = None,
        ip: str | None = None,
    ) -> tuple[User, MailResult | None]:
        store = SettingsStore(self.session, self.settings)
        if not await store.get("auth.registration_enabled"):
            raise ForbiddenAction("Регистрация закрыта администратором", code="registration_closed")
        self.limiter.check(
            f"register:{ip}", self.settings.mail_rate_limit * 2, self.settings.mail_rate_window
        )
        email = normalise_email(email)
        username = normalise_username(username)
        if not EMAIL_RE.match(email):
            raise ValidationFailed("Некорректный адрес электронной почты", code="invalid_email")
        if not USERNAME_RE.match(username):
            raise ValidationFailed(
                "Имя пользователя: 3–32 символа, латиница, цифры, «_» и «-»", code="invalid_username"
            )
        problem = password_problem(password, (await self.policy())["password_min_length"])
        if problem:
            raise ValidationFailed(problem, code="weak_password")

        await self.captcha.verify(
            self.session,
            captcha_id=captcha_id,
            captcha_answer=captcha_answer,
            captcha_token=captcha_token,
            ip=ip,
        )

        verified = not (await self.policy())["verification_required"]
        user = await self.users.create(
            email=email,
            username=username,
            password=password,
            display_name=(display_name or "").strip() or None,
            verified=verified,
        )
        # дерево одно: у нового пользователя появляется его папка-корень
        from neurocad_dev.back.nav.service import NavService

        await NavService(self.session).ensure_user_folder(user)
        result: MailResult | None = None
        if not verified:
            result = await self._send_verification(user)
        await self._run_hook("after_register", user)
        return user, result

    async def resend_verification(self, email: str, ip: str | None = None) -> MailResult | None:
        self.limiter.check(f"resend:{ip}", self.settings.mail_rate_limit, self.settings.mail_rate_window)
        user = await self.users.by_email(email)
        if user is None or user.is_verified:
            return None  # do not reveal whether the account exists
        return await self._send_verification(user)

    async def _app_title(self) -> str:
        store = SettingsStore(self.session, self.settings)
        return str(await store.get("app.title") or "neurocad-dev")

    async def _send_verification(self, user: User) -> MailResult:
        token = await self._issue_token(user, VERIFY, ttl_minutes=VERIFY_TTL_MIN)
        link = self._link(f"/verify-email/{token}")
        subject, text, html = render_verification(await self._app_title(), link, VERIFY_TTL_MIN)
        return await self.mailer.send(user.email, subject, text, html)

    async def verify_email(self, token: str) -> User:
        user = await self._consume_token(token, VERIFY)
        user.is_verified = True
        await self.session.commit()
        await self._run_hook("after_verify", user)
        return user

    # ------------------------------------------------------------------
    # password reset
    # ------------------------------------------------------------------

    async def request_password_reset(
        self,
        email: str,
        *,
        ip: str | None = None,
        captcha_id: str | None = None,
        captcha_answer: str | None = None,
        captcha_token: str | None = None,
    ) -> None:
        store = SettingsStore(self.session, self.settings)
        if not await store.get("auth.password_reset_enabled"):
            raise ForbiddenAction("Восстановление пароля отключено", code="reset_disabled")
        self.limiter.check(f"reset:{ip}", self.settings.mail_rate_limit, self.settings.mail_rate_window)
        await self.captcha.verify(
            self.session,
            captcha_id=captcha_id,
            captcha_answer=captcha_answer,
            captcha_token=captcha_token,
            ip=ip,
        )
        user = await self.users.by_email(email)
        if user is None:
            return  # silent: no account enumeration
        token = await self._issue_token(user, RESET, ttl_minutes=RESET_TTL_MIN)
        link = self._link(f"/reset-password/{token}")
        subject, text, html = render_reset(await self._app_title(), link, RESET_TTL_MIN)
        await self.mailer.send(user.email, subject, text, html)

    async def reset_password(self, token: str, new_password: str) -> User:
        problem = password_problem(new_password, (await self.policy())["password_min_length"])
        if problem:
            raise ValidationFailed(problem, code="weak_password")
        user = await self._consume_token(token, RESET)
        user.password_hash = hash_password(new_password)
        user.failed_logins = 0
        await self.session.commit()
        await self.revoke_all(user.id)
        return user

    async def change_password(self, user: User, current: str, new: str, *, keep_sid: str | None) -> None:
        if not verify_password(current, user.password_hash):
            raise InvalidCredentials("Текущий пароль неверен", code="wrong_password")
        problem = password_problem(new, (await self.policy())["password_min_length"])
        if problem:
            raise ValidationFailed(problem, code="weak_password")
        if current == new:
            raise ValidationFailed("Новый пароль совпадает с текущим", code="same_password")
        user.password_hash = hash_password(new)
        await self.session.commit()
        await self.revoke_all(user.id, keep=keep_sid)

    # ------------------------------------------------------------------
    # admin: first superadmin
    # ------------------------------------------------------------------

    async def ensure_superadmin(self) -> User | None:
        """Create the superadmin from ``SUPERADMIN_*`` on the first start."""
        if await self.users.count() > 0:
            return None
        email = self.settings.superadmin_email.strip()
        password = self.settings.superadmin_password
        if not email or not password:
            return None
        username = self.settings.superadmin_username or "admin"
        user = User(
            email=normalise_email(email),
            username=username,
            password_hash=hash_password(password),
            role="admin",
            is_verified=True,
            is_active=True,
            is_preset=True,
        )
        user.profile = Profile(display_name="Администратор")
        self.session.add(user)
        await self.session.commit()
        await self.session.refresh(user)
        return user

    async def ensure_preset_users(self, admin: User | None = None) -> None:
        """Предустановленные пользователи: ``admin`` (помечен) и ``guest``.

        ``guest`` — запись-«заглушка»: без пароля, вход с неё запрещён
        (роль ``guest``), но она нужна как владелец корня гостевого
        пространства и как «неудаляемый пользователь» по ТЗ.
        """
        admin_user = admin
        if admin_user is None:
            admin_user = (
                await self.session.execute(select(User).where(User.role == "admin").order_by(User.id))
            ).scalars().first()
        if admin_user is not None and not admin_user.is_preset:
            admin_user.is_preset = True
        guest = (
            await self.session.execute(select(User).where(User.username == "guest"))
        ).scalar_one_or_none()
        if guest is None:
            guest = User(
                email="guest@neurocad.local",
                username="guest",
                password_hash=None,
                role="guest",
                is_verified=True,
                is_active=True,
                is_preset=True,
            )
            guest.profile = Profile(display_name="Гость")
            self.session.add(guest)
        elif not guest.is_preset:
            guest.is_preset = True
        await self.session.commit()

    # ------------------------------------------------------------------
    # helpers
    # ------------------------------------------------------------------

    def _link(self, path: str) -> str:
        # Публичный адрес сайта для ссылок в письмах — APP_BASE_URL
        # (``base_url`` занят адресом LLM API и без схемы/хоста вовсе даёт
        # относительную ссылку вроде ``http://verify-email/...``).
        base = (self.settings.app_base_url or self.settings.base_url).rstrip("/")
        return f"{base}{path}" if base else path

    async def _issue_token(self, user: User, kind: str, *, ttl_minutes: int) -> str:
        token = new_token()
        now = utcnow()
        # only one live token of each kind per user
        await self.session.execute(
            delete(ActionToken).where(
                ActionToken.user_id == user.id, ActionToken.kind == kind, ActionToken.used_at.is_(None)
            )
        )
        self.session.add(
            ActionToken(
                user_id=user.id,
                kind=kind,
                token_hash=hash_token(token),
                created_at=now,
                expires_at=now + timedelta(minutes=ttl_minutes),
            )
        )
        await self.session.commit()
        return token

    async def _consume_token(self, token: str, kind: str) -> User:
        digest = hash_token(token)
        row = (
            await self.session.execute(select(ActionToken).where(ActionToken.token_hash == digest))
        ).scalar_one_or_none()
        if row is None or row.kind != kind or row.used_at is not None:
            raise ValidationFailed("Ссылка недействительна или уже использована", code="invalid_token")
        if (as_utc(row.expires_at) or utcnow()) < utcnow():
            raise ValidationFailed("Срок действия ссылки истёк — запросите новую", code="token_expired")
        row.used_at = utcnow()
        user = await self.users.by_id(row.user_id)
        if user is None:
            raise NotFound("Пользователь не найден")
        return user

    # ------------------------------------------------------------------
    # profile helpers used by routers
    # ------------------------------------------------------------------

    async def update_account(self, user: User, *, email: str | None, username: str | None) -> User:
        if email is not None and email.strip():
            email = normalise_email(email)
            if not EMAIL_RE.match(email):
                raise ValidationFailed("Некорректный email", code="invalid_email")
            if email != user.email:
                other = await self.users.by_email(email)
                if other is not None and other.id != user.id:
                    raise Conflict("Этот email уже используется", code="email_taken")
                user.email = email
                if (await self.policy())["verification_required"]:
                    user.is_verified = False
        if username is not None and username.strip():
            username = normalise_username(username)
            if not USERNAME_RE.match(username):
                raise ValidationFailed("Некорректное имя пользователя", code="invalid_username")
            if username.lower() != user.username.lower():
                other = await self.users.by_username(username)
                if other is not None and other.id != user.id:
                    raise Conflict("Это имя пользователя занято", code="username_taken")
                user.username = username
        await self.session.commit()
        await self.session.refresh(user, attribute_names=["profile"])
        return user

    async def update_profile(
        self,
        user: User,
        *,
        display_name: str | None = None,
        phone: str | None = None,
        bio: str | None = None,
        locale: str | None = None,
        timezone: str | None = None,
        home_path: str | None = None,
        unset: set[str] | None = None,
    ) -> User:
        profile = user.profile or Profile(user_id=user.id)
        if display_name is not None:
            profile.display_name = display_name.strip()[:120] or None
        if phone is not None:
            profile.phone = phone.strip()[:32] or None
        if bio is not None:
            profile.bio = bio.strip()[:500] or None
        if locale is not None:
            profile.locale = locale[:10] or "ru"
        if timezone is not None:
            profile.timezone = timezone[:64] or "UTC"
        if home_path is not None:
            profile.home_path = home_path.strip()[:255] or None
        user.profile = profile
        await self.session.commit()
        await self.session.refresh(user, attribute_names=["profile"])
        return user


def serialise(user: User) -> dict[str, Any]:
    return user_public(user)
