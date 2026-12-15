# neurocad_dev/back/manager.py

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
from pathlib import Path
from typing import Any

from alembic.config import Config
from fastapi import Depends, Request, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.admin.service import AdminService
from neurocad_dev.back.auth.models import User
from neurocad_dev.back.auth.service import AuthService
from neurocad_dev.back.captcha.service import CaptchaService
from neurocad_dev.back.errors import ForbiddenAction, NotAuthenticated
from neurocad_dev.back.mail.mailer import Mailer
from neurocad_dev.back.nav.catalog import ModuleCatalog
from neurocad_dev.back.nav.roles import RoleService
from neurocad_dev.back.nav.service import NavService, Viewer
from neurocad_dev.back.ratelimit import RateLimiter
from neurocad_dev.back.settings import AuthSettings
from neurocad_dev.db.base import Base, load_models
from neurocad_dev.db.database import Database
from neurocad_dev.db.external import ExternalDatabases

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
        #: module roots to keep in ``nc_modules`` — ``{path: dotted package}``
        self.module_roots: dict[Path, str] = {}
        #: extra UI bundles, mounted at ``/ui/<name>.js`` and loaded by the SPA
        self.ui_entries: dict[str, Path] = {}
        #: external databases from ``DB_<NAME>_URL`` (see db/external.py)
        self.external = ExternalDatabases()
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

    def nav_service(self, session: AsyncSession) -> NavService:
        return NavService(session)

    def role_service(self, session: AsyncSession) -> RoleService:
        return RoleService(session)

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

    def viewer(self) -> Any:
        """Dependency: the signed-in user, or a guest (role ``guest``)."""
        get_session = self.get_session

        async def dependency(request: Request, session: AsyncSession = Depends(get_session)) -> Viewer:
            user = await self.resolve_user(session, request)
            return Viewer(user)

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
            load_models()
            await self.database.create_all(Base.metadata)
        async with self.database.session() as session:
            created = await self.auth_service(session).ensure_superadmin()
            await self.auth_service(session).ensure_preset_users(created)
            await RoleService(session).ensure_system_roles()
            await self._ensure_tree(session)
            await self._ensure_builtin_modules(session)
        if created is not None:
            logger.info("Superadmin %s created", created.email)
        for root, package in self.module_roots.items():
            await self.sync_modules(root, package)

    async def _ensure_builtin_modules(self, session: Any) -> None:
        """Встроенные модули библиотеки — строки в ``nc_modules`` (идемпотентно).

        Сейчас это «HTML-страница» (``htmlpage``): модуль поставляется с
        библиотекой, поэтому в каталоге модулей он есть всегда, даже когда
        проект не приносит своих ``app/core``. Свои модули проект синкает
        через ``auto_discover``.
        """
        from neurocad_dev.back.nav.models import NavModule, utcnow
        from neurocad_dev.htmlpage import router as html_router

        name = html_router.MODULE_NAME
        now = utcnow()

        async def _upsert() -> None:
            row = (await session.execute(select(NavModule).where(NavModule.name == name))).scalar_one_or_none()
            if row is None:
                session.add(
                    NavModule(
                        name=name,
                        title=html_router.TITLE,
                        version=html_router.VERSION,
                        description=html_router.DESCRIPTION,
                        is_present=True,
                        last_synced_at=now,
                    )
                )
            else:
                row.title = html_router.TITLE or row.title
                row.version = html_router.VERSION or row.version
                row.description = html_router.DESCRIPTION or row.description
                row.is_present = True
                row.last_synced_at = now
            await session.commit()

        try:
            await _upsert()
        except IntegrityError:
            # два воркера стартуют одновременно: второй упирается в UNIQUE(name) —
            # откатываемся и просто обновляем уже вставленную строку
            await session.rollback()
            await _upsert()

    async def _ensure_tree(self, session: Any) -> None:
        """Предопределённое дерево: папка «Пользователи» и папка каждого пользователя."""
        svc = self.nav_service(session)
        await svc.ensure_system_tree()
        users = (await session.execute(select(User).order_by(User.id))).scalars().all()
        for user in users:
            await svc.ensure_user_folder(user)

    async def sync_modules(self, root: Path | str, package: str) -> list[str]:
        """Register every module folder in ``nc_modules`` (idempotent)."""
        async with self.database.session() as session:
            names = await ModuleCatalog(session).sync(Path(root), package)
        logger.info("modules in %s: %s", root, ", ".join(names) or "none")
        return names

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
