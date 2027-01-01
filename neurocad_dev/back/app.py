# neurocad_dev/back/app.py

"""``create_app`` — the whole application in one call.

A minimal project::

    # main.py
    from neurocad_dev.back import create_app

    app = create_app()            # reads .env: SECRET_KEY, DATABASE_URL, SMTP_*, ...

and ``uvicorn main:app`` gives you the API plus the bundled admin UI at ``/``.

Included out of the box:

* ``/auth/*``     login, registration, e-mail confirmation, password reset
* ``/nav``        cards (module instances) — personal and shared spaces
* ``/core/*``     module catalogue and role rights (superadmin)
* ``/profile``    the signed-in user's data
* ``/admin/*``    users, statistics and settings (admin role)
* ``/``           React SPA from the project's build (``create_app(frontend=...)``)
* first start     tables are created and the superadmin from ``SUPERADMIN_*``
                  is provisioned
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path
from collections.abc import Mapping
from collections.abc import Callable
from typing import Any, AsyncIterator

from fastapi import Depends, FastAPI

from neurocad_dev.back.admin.router import build_router as build_admin_router
from neurocad_dev.back.auth.router import build_router as build_auth_router
from neurocad_dev.back.errors import register_handlers
from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.nav.router import build_router as build_nav_router
from neurocad_dev.back.profile.router import build_router as build_profile_router
from neurocad_dev.back.settings import AuthSettings
from neurocad_dev.core.registry import App
from neurocad_dev.db.external import ExternalDatabases, declare_registry, declared_names
from neurocad_dev.utils.cors import setup_cors

__all__ = ["create_app"]

logger = logging.getLogger("neurocad_dev")


def create_app(
    *,
    settings: AuthSettings | None = None,
    auto_discover: str | None = None,
    frontend: bool | str = True,
    migrate: bool = False,
    cors_origins: list[str] | None = None,
    debug: bool | None = None,
    lifespan: Any = None,
    external_urls: Mapping[str, str] | None = None,
    starter: bool = False,
    **fastapi_kwargs: Any,
) -> App:
    """Build the application.

    Parameters
    ----------
    settings:
        ``AuthSettings`` instance; by default it is read from ``.env``.
    auto_discover:
        Dotted package with business modules (e.g. ``"app.core"``); every
        package exporting ``router`` is mounted. ``None`` — skip.
    frontend:
        Serve the bundled SPA at ``/``. Disable when the UI is served
        elsewhere (nginx).
    migrate:
        Schema is owned by Alembic (``neurocad-dev migrate``): tables are not
        created on startup, and a lagging schema is logged as a warning.
    cors_origins:
        Extra allowed origins. Same-origin (the default) needs nothing.
    external_urls:
        External databases by name (``{"crm": "mysql+asyncmy://..."}``).
        When omitted, every ``DB_<NAME>_URL`` from the environment and
        ``.env`` is used — the usual way.
    lifespan:
        Extra lifespan hook; it is chained with the built-in one.
    starter:
        Mount the built-in starter (``neurocad_dev.starter``): DeepSeek chat,
        the module menu for the bundled UI and the adapters the ported forms
        call. Off by default — a plain scaffold stays a plain scaffold.
    """
    cfg = settings or AuthSettings()
    manager = AuthManager(cfg, migrate=migrate)

    # external databases are declared by name in .env (DB_<NAME>_URL); the
    # module-facing registry is global, so `Depends(external("crm"))` works
    # from any module without passing the app around
    external_databases = ExternalDatabases(external_urls if external_urls is not None else declared_names())
    manager.external = external_databases
    declare_registry(external_databases)

    base_lifespan = lifespan

    @asynccontextmanager
    async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
        await manager.startup()
        await external_databases.start()
        logger.info("neurocad-dev auth ready (%s)", manager.database.kind)
        try:
            if base_lifespan is not None:
                context = base_lifespan(app)
                await context.__aenter__()
            yield
        finally:
            if base_lifespan is not None:
                await context.__aexit__(None, None, None)
            await external_databases.close()
            await manager.shutdown()

    kwargs: dict[str, Any] = {
        "title": cfg.app_title,
        "description": "neurocad-dev: FastAPI scaffold with built-in auth and admin UI",
        "debug": debug if debug is not None else cfg.env != "prod",
        "lifespan": _lifespan,
    }
    kwargs.update(fastapi_kwargs)
    app = App(**kwargs)
    app.state.auth = manager
    app.state.settings = cfg

    register_handlers(app)
    if cors_origins:
        setup_cors(app, host="prod", extra_origins=cors_origins)

    # ---- Именованные наборы роутов ядра ----------------------------------
    #
    # Каждый набор можно ЗАМЕНИТЬ модулем: он объявляет в ``module.py``
    #   REPLACES = ["routes:auth"]         # /auth/*
    # и приносит свой роутер с тем же префиксом. Core-набор с заменённым
    # именем не включается; роутер модуля включается как обычно. Имена:
    #   auth      — /auth/* (вход, регистрация, сессии, подтверждение, пароль)
    #   nav       — /nav/* (навигатор, карточки, домены)
    #   profile   — /profile/* (профиль, привязки, смена почты/пароля)
    #   admin     — /admin/* (пользователи, настройки, статистика)
    #   blog      — /blog/* (встроенный модуль «Блог»)
    #   htmltemplate — /htmltemplate/*
    #   webapp    — /webapp/* (мета, стартовая карточка, вход в дочернее)
    #   catalog   — /catalog/*
    #   starter   — /me/status, /auth/oauth/available и адаптеры форм
    #   chat      — /chat/* (прокси модели, история, база знаний)
    #   Двойная замена одного набора — ошибка старта.

    from neurocad_dev.blog import build_router as build_blog_router
    from neurocad_dev.blog import router as blog_router_doc
    from neurocad_dev.blog.router import build_public_router as build_blog_public_router
    from neurocad_dev.htmltemplate import build_router as build_htmltemplate_router
    from neurocad_dev.htmltemplate import router as htmltemplate_router
    from neurocad_dev.webapp import build_router as build_webapp_router
    from neurocad_dev.webapp import module as webapp_router
    from neurocad_dev.catalog import build_router as build_catalog_router
    from neurocad_dev.catalog import router as catalog_router
    from neurocad_dev.back.nav.service import register_module_document

    register_module_document(blog_router_doc.MODULE_NAME, blog_router_doc)
    register_module_document(htmltemplate_router.MODULE_NAME, htmltemplate_router)
    register_module_document(webapp_router.MODULE_NAME, webapp_router)
    register_module_document(catalog_router.MODULE_NAME, catalog_router)

    #: {(name): router} — строится лениво, чтобы включать только не заменённые
    core_route_builders: dict[str, Callable[[], Any]] = {
        "auth": lambda: build_auth_router(manager),
        "nav": lambda: build_nav_router(manager),
        "profile": lambda: build_profile_router(manager),
        "admin": lambda: build_admin_router(manager),
        "blog": lambda: build_blog_router(manager),
        "htmltemplate": lambda: build_htmltemplate_router(manager),
        "webapp": lambda: build_webapp_router(manager),
        "catalog": lambda: build_catalog_router(manager),
    }
    if starter:
        # Imported here, not at module import: a project without the starter
        # must not even map its tables.
        from neurocad_dev.starter import build_starter_router
        from neurocad_dev.starter.chat import build_chat_router
        from neurocad_dev.starter.models import ChatSession  # noqa: F401  (registers nc_chats)

        core_route_builders["starter"] = lambda: build_starter_router(manager)
        core_route_builders["chat"] = lambda: build_chat_router(manager)

    # ---- Модули проекта: их REPLACES определяют, какие core-наборы не включать
    discovered: list[Any] = []
    replaced_routes: dict[str, str] = {}  # name -> module
    if auto_discover:
        from importlib import import_module

        from neurocad_dev.core.discovery import discover_modules

        from neurocad_dev.back.module_settings import build_module_settings_router

        discovered = discover_modules(auto_discover)
        for module in discovered:
            doc = module.document
            if doc is None:
                continue
            for item in getattr(doc, "REPLACES", None) or ():
                item = str(item)
                if not item.startswith("routes:"):
                    continue  # контракты заменяются через contracts.register
                route_name = item.split(":", 1)[1]
                if route_name not in core_route_builders:
                    raise RuntimeError(
                        f"модуль '{module.name}': REPLACES «{item}» — нет такого набора роутов ядра "
                        f"(есть: {', '.join(sorted(core_route_builders))})"
                    )
                if route_name in replaced_routes and replaced_routes[route_name] != module.name:
                    raise RuntimeError(
                        f"набор роутов ядра «{route_name}» уже заменён модулем '{replaced_routes[route_name]}'; "
                        f"модуль '{module.name}' не может заменить его ещё раз"
                    )
                replaced_routes[route_name] = module.name

    # Что заменено модулями (для диагностики/лога)
    app.state.replaced_routes = dict(replaced_routes)
    from neurocad_dev.core import contracts as _contracts

    app.state.replaced_contracts = _contracts.replaced()
    if app.state.replaced_contracts:
        logger.info("contracts replaced: %s", app.state.replaced_contracts)

    for route_name, builder in core_route_builders.items():
        if route_name in replaced_routes:
            logger.info(
                "core routes '%s' replaced by module '%s'", route_name, replaced_routes[route_name]
            )
            continue
        app.include_router(builder())
        if route_name == "blog":
            # публичные /blog/* (статьи для спутников) — часть набора «blog»
            app.include_router(build_blog_public_router(manager))

    # Единый API настроек (GET/PATCH /api/<module>/settings) — и для встроенных
    # модулей библиотеки, если они объявили SETTINGS (напр. catalog: random_start).
    from neurocad_dev.back.module_settings import (
        build_module_settings_router as _build_module_settings,
    )

    for _doc in (catalog_router, blog_router_doc, htmltemplate_router, webapp_router):
        if getattr(_doc, "SETTINGS", None):
            _settings_router = _build_module_settings(manager, _doc.MODULE_NAME)
            if _settings_router is not None:
                app.include_router(_settings_router)

    @app.get("/health/databases", include_in_schema=False)
    async def databases_health(_admin: Any = Depends(manager.current_admin())) -> dict[str, Any]:
        """Reachability of every external database (admins only, no credentials)."""
        items = []
        for entry in external_databases.describe():
            reachable = await external_databases.db(entry["name"]).ping()
            items.append({**entry, "reachable": reachable})
        return {"databases": items}

    if auto_discover:
        from importlib import import_module

        from neurocad_dev.back.nav.service import register_module_document
        from neurocad_dev.back.module_settings import build_module_settings_router

        for module in discovered:
            app.include_module(module)
            if module.document is not None:
                # UI_PATH/ICON/MENU модуля нужны меню — держим документ под рукой
                register_module_document(module.name, module.document)
            # Единый API настроек модуля: модуль объявил SETTINGS — получает
            # /api/<module>/settings и шестерёнку в сайдбаре без ручных роутов.
            settings_router = build_module_settings_router(manager, module.name)
            if settings_router is not None:
                app.include_router(settings_router)
        package = import_module(auto_discover)
        # namespace-пакет может иметь несколько корней (проект + библиотека):
        # регистрируем все, чтобы база знаний и менеджер видели модули в каждом.
        for root_path in package.__path__:
            manager.module_roots[Path(root_path)] = auto_discover
        # Межмодульные зависимости: REQUIRED (REQUIRES) и необязательные (OPTIONAL)
        # в module.py. Без обязательного соседа модуль не сможет работать —
        # падаем с понятным списком; опциональные просто отмечаем в логе.
        registered = set(app.modules)
        missing_required: dict[str, list[str]] = {}
        for name, module in app.modules.items():
            doc = module.document
            if doc is None:
                continue
            req = getattr(doc, "REQUIRES", None) or ()
            if isinstance(req, str):
                req = [req]
            absent = [str(x) for x in req if str(x) not in registered]
            if absent:
                missing_required[name] = absent
        if missing_required:
            detail = "; ".join(f"{m} требует {', '.join(deps)}" for m, deps in sorted(missing_required.items()))
            raise RuntimeError(f"модули не подключены (REQUIRES): {detail}")
        logger.info("modules registered: %s", ", ".join(app.modules))

    if frontend:
        from neurocad_dev.front.server import mount_frontend, mount_ui_entries

        mount_ui_entries(app, manager.ui_entries)
        directory = frontend if isinstance(frontend, str) else None
        if not mount_frontend(app, directory=directory):
            # Nothing to serve: the library ships no prebuilt UI, so say where a
            # build would go instead of guessing.
            logger.warning(
                "Frontend bundle not found — build the project UI (e.g. `npm run build` in %s) "
                "and pass create_app(frontend=\"ui_dist\")",
                Path(__file__).resolve().parent.parent / "front" / "src",
            )

    return app
