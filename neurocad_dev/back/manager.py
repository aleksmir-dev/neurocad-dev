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
from collections.abc import AsyncIterator, Awaitable, Callable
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
from neurocad_dev.core import contracts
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
        # Реализации по умолчанию для заменяемых контрактов ядра (см.
        # neurocad_dev/core/contracts.py): модуль может заменить любую из них
        # через contracts.register(name, factory, owner="<module>").
        self._register_contract_defaults()
        self.limiter = RateLimiter()
        #: провайдеры доп. полей для GET /api/me/status (тариф и т.п.):
        #: project registers an async fn(session, user) -> dict here
        self.status_providers: list[Callable[[AsyncSession, Any], Awaitable[dict[str, Any]]]] = []
        #: хуки встроенного чата (starter):
        #: ``before_message(session, user, path, body) -> dict | None`` —
        #:   проверка лимитов перед запросом к модели; вернул dict — ответ
        #:   клиенту (статус/тело) вместо вызова модели;
        #: ``after_usage(session, user, usage: dict) -> None`` — после ответа
        #:   модели: учёт токенов (usage из SSE: input_tokens/output_tokens...).
        #: ``after_stream(session, user, path, body) -> str | None`` — после
        #:   ответа модели: вернул текст — он дописывается в ответ отдельным
        #:   блоком (например, ссылка на картинку или .pptx).
        self.chat_hooks: dict[str, list[Callable[..., Awaitable[Any]]]] = {
            "before_message": [],
            "after_usage": [],
            "after_stream": [],
        }
        #: хуки событий авторизации (проект): после регистрации и подтверждения
        #: почты — например, подарочный Pro. ``after_register(session, user)``,
        #: ``after_verify(session, user)``.
        self.auth_hooks: dict[str, list[Callable[..., Awaitable[Any]]]] = {
            "after_register": [],
            "after_verify": [],
        }
        #: шина событий проекта (aai_core.events): ``event_hooks[event]`` —
        #: список async fn(payload) -> None; например событие ``usage``
        #: (расход токенов) слушает модуль billing.
        self.event_hooks: dict[str, list[Callable[..., Awaitable[Any]]]] = {}
        #: cookie «вход в дочернее приложение» (суперадмин корня зашёл как админ
        #: экземпляра webapp) — id экземпляра; Host-домен имеет приоритет.
        self.webapp_cookie_name: str = "nc_webapp_id"

    # ---- services (контракты, заменимые модулем) ------------------------

    def _register_contract_defaults(self) -> None:
        """Реализации ядра по умолчанию: контракт заменяется через contracts.register."""

        def _auth_service(manager: Any, session: AsyncSession, nav_id: int = 0) -> AuthService:
            return AuthService(
                manager.settings,
                session,
                captcha=manager.captcha,
                mailer=manager.mailer,
                limiter=manager.limiter,
                nav_id=nav_id,
                hooks=manager.auth_hooks,
            )

        def _admin_service(manager: Any, session: AsyncSession, nav_id: int = 0) -> AdminService:
            return AdminService(manager.settings, session, nav_id)

        def _nav_service(manager: Any, session: AsyncSession) -> NavService:
            return NavService(session, app_provider=bool(manager.settings.app_provider))

        def _role_service(manager: Any, session: AsyncSession, nav_id: int = 0) -> RoleService:
            return RoleService(session, nav_id)

        def _mailer(manager: Any) -> Mailer:
            return Mailer(manager.settings)

        def _captcha(manager: Any) -> CaptchaService:
            return CaptchaService(manager.settings)

        def _llm(manager: Any, session: AsyncSession, user_id: int = 0) -> Any:
            from neurocad_dev.utils.llm import resolve_llm as _resolve

            return _resolve(manager.settings, session, user_id=user_id)

        defaults = {
            "auth_service": (_auth_service, "AuthService: вход, сессии, регистрация, подтверждение e-mail, пароль"),
            "admin_service": (_admin_service, "AdminService: пользователи в админке"),
            "role_service": (_role_service, "RoleService: роли и права"),
            "nav_service": (_nav_service, "NavService: навигатор"),
            "mailer": (_mailer, "Mailer: отправка писем"),
            "captcha": (_captcha, "CaptchaService: капча"),
            "llm": (_llm, "резолвер LLM (resolve_llm)"),
        }
        for name, (fn, title) in defaults.items():
            # если модуль уже зарегистрировал свою реализацию (напр. при
            # переинициализации) — не перетираем её реализацией ядра
            if not contracts.has(name):
                contracts.register(name, fn, owner="library", title=title)

    @property
    def captcha(self) -> CaptchaService:
        return contracts.resolve("captcha", self)

    @property
    def mailer(self) -> Mailer:
        return contracts.resolve("mailer", self)

    def auth_service(self, session: AsyncSession, nav_id: int = 0) -> AuthService:
        return contracts.resolve("auth_service", self, session, nav_id)

    def admin_service(self, session: AsyncSession, nav_id: int = 0) -> AdminService:
        return contracts.resolve("admin_service", self, session, nav_id)

    def nav_service(self, session: AsyncSession) -> NavService:
        return contracts.resolve("nav_service", self, session)

    def role_service(self, session: AsyncSession, nav_id: int = 0) -> RoleService:
        return contracts.resolve("role_service", self, session, nav_id)

    async def resolve_llm(self, session: AsyncSession, user_id: int = 0) -> Any:
        """Действующая конфигурация LLM (контракт ``llm``, заменим модулем).

        ``user_id`` (0 — системный): модуль «LLM» может подставить ключ/модель
        этого пользователя; гостевой чат техподдержки вызывает без user_id.
        """
        return await contracts.resolve("llm", self, session, user_id=user_id)

    # ---- token <-> user ---------------------------------------------

    def token_from_request(self, request: Request) -> str | None:
        token = request.cookies.get(self.settings.cookie_name)
        if token:
            return token
        header = request.headers.get("authorization", "")
        if header.lower().startswith("bearer "):
            return header[7:].strip() or None
        return None

    async def request_nav_id(self, session: AsyncSession, request: Request) -> int:
        """Экземпляр webapp, к которому относится запрос.

        ``Host`` → карточка webapp с подтверждённым доменом (её ``id`` = nav_id);
        иначе корневой webapp (``ROOT_NAV_ID = 0``).
        """
        host = (request.headers.get("host") or "").split(":")[0].strip().lower()
        if host and host not in ("127.0.0.1", "localhost"):
            from neurocad_dev.back.nav.domains import get_node_by_domain

            node = await get_node_by_domain(session, host)
            if node is not None and getattr(node, "module", None) == "webapp":
                return int(node.id)
        # контекст «вход в дочернее приложение» (cookie, ставится /webapp/{id}/enter):
        # только если это живой экземпляр webapp
        raw = (request.cookies.get(getattr(self, "webapp_cookie_name", "nc_webapp_id")) or "").strip()
        if raw.isdigit():
            from neurocad_dev.back.nav.models import NavNode

            node = await session.get(NavNode, int(raw))
            if node is not None and not node.is_delete and getattr(node, "module", None) == "webapp":
                return int(node.id)
        return 0

    async def resolve_user(self, session: AsyncSession, request: Request) -> User | None:
        nav_id = await self.request_nav_id(session, request)
        service = self.auth_service(session, nav_id)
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
        # База знаний: фоновая проверка версий источников после старта (не при
        # старте тяжёлая сборка: пересобираются только изменившиеся источники —
        # новая версия модуля/приложения, правка статьи). Старт не тормозим.
        try:
            from neurocad_dev.back.knowledge import schedule_sync as _knowledge_sync

            _knowledge_sync(self)
        except Exception as exc:  # noqa: BLE001 — БЗ не должна ломать старт
            logger.warning("knowledge schedule_sync failed: %s", exc)

    async def _ensure_builtin_modules(self, session: Any) -> None:
        """Встроенные модули библиотеки — строки в ``nc_modules`` (идемпотентно).

        * ``webapp`` — неудаляемый модуль-«приложение»: users/roles/auth/
          settings входят в него, а не в отдельные «системные модули»;
        * ``blog`` — модуль «Блог» (страницы статей для каталога и чата).

        «Системные» строки ``nc_modules`` (auth, users, admin, captcha, mail,
        nav, profile, security, social) — это части ядра/webapp, не модули:
        убираем их из каталога (если остались от старого sync).
        """
        from neurocad_dev.back.nav.models import NavModule, utcnow
        from neurocad_dev.blog import router as html_router
        from neurocad_dev.htmltemplate import router as htmltemplate_router
        from neurocad_dev.catalog import router as catalog_router
        from neurocad_dev.webapp.module import (
            DESCRIPTION as WEBAPP_DESC,
            MODULE_NAME as WEBAPP,
            TITLE as WEBAPP_TITLE,
            VERSION as WEBAPP_VERSION,
        )

        now = utcnow()
        builtins = [
            (WEBAPP, WEBAPP_TITLE, WEBAPP_VERSION, WEBAPP_DESC),
            (html_router.MODULE_NAME, html_router.TITLE, html_router.VERSION, html_router.DESCRIPTION),
            (
                htmltemplate_router.MODULE_NAME,
                htmltemplate_router.TITLE,
                htmltemplate_router.VERSION,
                htmltemplate_router.DESCRIPTION,
            ),
            (catalog_router.MODULE_NAME, catalog_router.TITLE, catalog_router.VERSION, catalog_router.DESCRIPTION),
        ]
        system_names = [
            "admin", "auth", "captcha", "mail", "nav", "profile", "security", "social", "users",
        ]

        async def _upsert() -> None:
            for name, title, version, description in builtins:
                row = (await session.execute(select(NavModule).where(NavModule.name == name))).scalar_one_or_none()
                if row is None:
                    session.add(
                        NavModule(
                            name=name,
                            title=title,
                            version=version,
                            description=description,
                            is_present=True,
                            last_synced_at=now,
                        )
                    )
                else:
                    row.title = title or row.title
                    row.version = version or row.version
                    row.description = description or row.description
                    row.is_present = True
                    row.last_synced_at = now
            # системные части ядра — не модули: убрать из каталога
            from sqlalchemy import delete as sa_delete

            await session.execute(sa_delete(NavModule).where(NavModule.name.in_(system_names)))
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
