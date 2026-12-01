"""``AuthManager`` — owns database, services and FastAPI dependencies.

One instance per application. It is also usable standalone (tests, scripts):

    manager = AuthManager(AuthSettings())
    await manager.startup()                       # tables + superadmin
    async with manager.database.session() as s:
        service = manager.auth_service(s)

FastAPI integration happens inside ``neurocad_dev.back.app.create_app``.
"""

from __future__ import annotations

import logging
import os
import secrets
from collections.abc import AsyncIterator
from typing import Any

from alembic.config import Config
from fastapi import Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.admin.service import AdminService
from neurocad_dev.back.auth.models import User
from neurocad_dev.back.auth.service import AuthService
from neurocad_dev.back.captcha.service import CaptchaService
from neurocad_dev.back.errors import ForbiddenAction, NotAuthenticated
from neurocad_dev.back.mail.mailer import Mailer
from neurocad_dev.back.ratelimit import RateLimiter
from neurocad_dev.back.settings import AuthSettings
from neurocad_dev.db.base import Base
from neurocad_dev.db.database import Database

__all__ = ["AuthManager"]

logger = logging.getLogger("neurocad_dev.auth")


class AuthManager:
    def __init__(
        self,
        settings: AuthSettings | None = None,
        *,
        database: Database | None = None,
        migrate: bool = False,
    ) -> None:
        self.settings = settings or AuthSettings()
        # ``migrate``: schemas are managed by Alembic, so never create tables
        # on startup — a missing ``alembic upgrade`` should fail loudly.
        self.migrate = migrate
        if not self.settings.secret_key:
            self.settings.secret_key = os.getenv("SECRET_KEY") or secrets.token_hex(32)
            logger.warning(
                "SECRET_KEY is not set — using an ephemeral key, sessions will not "
                "survive a restart. Add SECRET_KEY=... to .env"
            )
        self.database = database or Database(self.settings.database_url or None)
        self.captcha = CaptchaService(self.settings)
        self.mailer = Mailer(self.settings)
        self.limiter = RateLimiter()

    # ---- services ----------------------------------------------------

    def auth_service(self, session: AsyncSession) -> AuthService:
        return AuthService(
            self.settings, session, captcha=self.captcha, mailer=self.mailer, limiter=self.limiter
        )

    def admin_service(self, session: AsyncSession) -> AdminService:
        return AdminService(self.settings, session)

    # ---- token <-> user ---------------------------------------------

    def token_from_request(self, request: Request) -> str | None:
        token = request.cookies.get(self.settings.cookie_name)
        if token:
            return token
        header = request.headers.get("authorization", "")
        if header.lower().startswith("bearer "):
            return header[7:].strip() or None
        return None

    async def resolve_user(self, session: AsyncSession, request: Request) -> User | None:
        service = self.auth_service(session)
        cookie = request.cookies.get(self.settings.cookie_name)
        if cookie:
            user = await service.resolve_token(cookie)
            if user is not None:
                return user
        header = request.headers.get("authorization", "")
        if header.lower().startswith("bearer "):
            return await service.resolve_token(header[7:].strip() or None)
        return None

    # ---- FastAPI dependencies ---------------------------------------

    async def get_session(self) -> AsyncIterator[AsyncSession]:
        async with self.database.session() as session:
            yield session

    def current_user(self) -> Any:
        get_session = self.get_session

        async def dependency(
            request: Request, session: AsyncSession = Depends(get_session)
        ) -> User:
            user = await self.resolve_user(session, request)
            if user is None:
                raise NotAuthenticated("Требуется вход в систему")
            return user

        return dependency

    def current_admin(self) -> Any:
        current = self.current_user()

        async def dependency(user: User = Depends(current)) -> User:
            if user.role != "admin":
                raise ForbiddenAction("Недостаточно прав", code="admin_required")
            return user

        return dependency

    # ---- cookies -----------------------------------------------------

    def set_session_cookie(self, response: Response, token: str, max_age: int) -> None:
        response.set_cookie(
            self.settings.cookie_name,
            token,
            max_age=max_age,
            httponly=True,
            secure=self.settings.cookie_secure,
            samesite="lax",
            path="/",
            domain=self.settings.cookie_domain,
        )

    def clear_session_cookie(self, response: Response) -> None:
        response.delete_cookie(self.settings.cookie_name, path="/", domain=self.settings.cookie_domain)

    # ---- lifecycle ---------------------------------------------------

    async def startup(self) -> None:
        if self.migrate:
            await self.check_migrations()
        elif self.database.auto_create:
            await self.database.create_all(Base.metadata)
        async with self.database.session() as session:
            created = await self.auth_service(session).ensure_superadmin()
        if created is not None:
            logger.info("Superadmin %s created", created.email)

    async def check_migrations(self) -> None:
        """Warn when the database lags behind ``head`` (never touches the schema)."""
        from alembic.script import ScriptDirectory

        import os

        from neurocad_dev.migrations import NC_VERSION_TABLE, library_versions, version_dirs

        versions = library_versions()
        config = Config()
        config.set_main_option("script_location", str(versions.parent))
        config.set_main_option(
            "version_locations", os.pathsep.join(str(p) for p in version_dirs(versions))
        )
        heads = set(ScriptDirectory.from_config(config).get_heads())

        current = await self.database.current_revision(NC_VERSION_TABLE)
        if heads and current not in heads:
            logger.warning(
                "Database schema is at %s, head is %s — run `neurocad-dev migrate`",
                current or "no revision",
                ", ".join(sorted(heads)),
            )

    async def shutdown(self) -> None:
        await self.database.dispose()
