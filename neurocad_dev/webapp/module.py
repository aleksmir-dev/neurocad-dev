# neurocad_dev/webapp/module.py

"""Описание модуля ``webapp`` и его меню.

Меню — декларация пунктов у модуля; оно одинаково для всех его экземпляров.
У ``webapp`` это системные разделы: Навигатор, Пользователи, Роли,
Настройки, Профиль. Каждый путь — от экземпляра: ``/core/webapp/<navId>/...``.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

MODULE_NAME = "webapp"
TITLE = "WebApp"
VERSION = "0.1.0"
DESCRIPTION = "Приложение целиком: навигатор, пользователи, роли, настройки, вход"
ICON = "layers"
UI_PATH = "/core/webapp"

#: Корневой экземпляр webapp платформы (карточки нет — это корень дерева).
ROOT_NAV_ID = 0

#: Меню модуля: одинаково для всех экземпляров; ``:navId`` подставляется
#: активным экземпляром. ``admin`` — пункт только для администратора экземпляра.
MENU: list[dict[str, object]] = [
    {"key": "navigator", "title": "Навигатор", "path": "/", "icon": "grid", "end": True},
    {"key": "overview", "title": "Обзор", "path": "/core/webapp/:navId/overview", "icon": "shield", "admin": True},
    {"key": "users", "title": "Пользователи", "path": "/core/webapp/:navId/users", "icon": "users", "admin": True},
    {"key": "roles", "title": "Роли", "path": "/core/webapp/:navId/roles", "icon": "key", "admin": True},
    {"key": "auth", "title": "Авторизация", "path": "/core/webapp/:navId/auth", "icon": "shield", "admin": True},
    {"key": "modules", "title": "Модули", "path": "/modules", "icon": "grid", "admin": True},
    {"key": "mail", "title": "Почта", "path": "/core/webapp/:navId/mail", "icon": "file", "admin": True},
    {"key": "llm", "title": "LLM", "path": "/core/webapp/:navId/llm", "icon": "sliders", "admin": True},
    {"key": "chat", "title": "Чат", "path": "/core/webapp/:navId/chat", "icon": "chat", "admin": True},
    {"key": "legal", "title": "Legal", "path": "/core/webapp/:navId/legal", "icon": "file", "admin": True},
    {"key": "domains", "title": "Домены", "path": "/core/webapp/:navId/domains", "icon": "grid", "admin": True},
    {"key": "settings", "title": "Настройки", "path": "/core/webapp/:navId/settings", "icon": "sliders", "admin": True},
    {"key": "profile", "title": "Профиль", "path": "/core/webapp/:navId/profile", "icon": "user"},
]


#: ключ настройки экземпляра: стартовая карточка (nav_id), открывается на ``/``
#: домена экземпляра вместо Навигатора. Хранится в nc_settings[nav_id].
LANDING_SETTING = "webapp.default_nav_id"


def _landing_of(config: dict[str, object] | None) -> int | None:
    try:
        value = int((config or {}).get(LANDING_SETTING) or 0)
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None


async def landing_nav_id(session: Any, nav_id: int, node: Any | None = None) -> tuple[int | None, str | None]:
    """Стартовая карточка экземпляра webapp: ``(nav_id, module)`` или ``(None, None)``.

    Для дочернего webapp — из ``nc_nav.config[LANDING_SETTING]`` его карточки;
    для корневого (0) — из ``nc_settings[nav_id=0]`` (ключ тот же). Карточка
    должна быть живой и лежать в дереве этого webapp.
    """
    from sqlalchemy import select

    from neurocad_dev.back.auth.models import SettingOverride
    from neurocad_dev.back.nav.models import NavNode
    from neurocad_dev.back.social.settings_store import SettingsStore

    raw: Any = None
    if nav_id == ROOT_NAV_ID:
        row = (
            await session.execute(
                select(SettingOverride).where(
                    SettingOverride.nav_id == 0, SettingOverride.key == LANDING_SETTING
                )
            )
        ).scalar_one_or_none()
        raw = row.value if row is not None else None
    else:
        if node is None:
            node = await session.get(NavNode, nav_id)
        if node is not None:
            import json

            try:
                cfg = json.loads(node.config) if node.config else {}
            except (TypeError, ValueError):
                cfg = {}
            raw = cfg.get(LANDING_SETTING)
    try:
        card_id = int(raw or 0)
    except (TypeError, ValueError):
        return None, None
    if card_id <= 0 or card_id == nav_id:
        return None, None
    card = await session.get(NavNode, card_id)
    if card is None or card.is_delete or not card.module:
        return None, None
    # карточка должна принадлежать этому экземпляру (его ветка)
    cursor: NavNode | None = card
    seen: set[int] = set()
    ok = nav_id == ROOT_NAV_ID
    while cursor is not None and cursor.id not in seen:
        seen.add(cursor.id)
        if cursor.id == nav_id:
            ok = True
            break
        if cursor.parent_id is None:
            break
        if nav_id == ROOT_NAV_ID:
            ok = True
            break
        cursor = await session.get(NavNode, cursor.parent_id)
    if not ok:
        return None, None
    return card.id, card.module


async def set_landing(session: Any, nav_id: int, card_id: int | None) -> None:
    """Записать стартовую карточку экземпляра (``card_id=None`` — Навигатор)."""
    value = str(card_id) if card_id else ""
    if nav_id == ROOT_NAV_ID:
        from neurocad_dev.back.auth.models import SettingOverride

        row = (
            await session.execute(
                select(SettingOverride).where(
                    SettingOverride.nav_id == 0, SettingOverride.key == LANDING_SETTING
                )
            )
        ).scalar_one_or_none()
        if row is None:
            row = SettingOverride(nav_id=0, key=LANDING_SETTING, is_secret=False)
            session.add(row)
        row.value = value
        await session.commit()
        return
    from neurocad_dev.back.nav.models import NavNode

    node = await session.get(NavNode, nav_id)
    if node is None:
        return
    import json

    try:
        cfg = json.loads(node.config) if node.config else {}
    except (TypeError, ValueError):
        cfg = {}
    if card_id:
        cfg[LANDING_SETTING] = int(card_id)
    else:
        cfg.pop(LANDING_SETTING, None)
    node.config = json.dumps(cfg, ensure_ascii=False) if cfg else None
    await session.commit()


async def _cards(session: Any, nav_id: int) -> list[dict[str, Any]]:
    """Карточки-модули дерева экземпляра (для выбора стартовой)."""
    from sqlalchemy import select

    from neurocad_dev.back.nav.models import NavNode

    rows = (
        await session.execute(
            select(NavNode).where(NavNode.is_delete.is_(False)).order_by(NavNode.sort_order, NavNode.name)
        )
    ).scalars().all()
    by_parent: dict[int | None, list[NavNode]] = {}
    for row in rows:
        by_parent.setdefault(row.parent_id, []).append(row)

    out: list[dict[str, Any]] = []

    def walk(parent_id: int | None, depth: int, seen: set[int]) -> None:
        for row in by_parent.get(parent_id, []):
            if row.id in seen or row.id == nav_id:
                continue
            seen.add(row.id)
            if row.module and row.module not in ("webapp",):
                out.append({"id": row.id, "name": row.name, "module": row.module, "depth": depth})
            walk(row.id, depth + 1, seen)

    if nav_id == ROOT_NAV_ID:
        walk(None, 0, set())
    else:
        walk(nav_id, 0, set())
    return out


def build_router(manager: Any = None) -> APIRouter:
    """Роутер модуля ``webapp``: меню, стартовая карточка экземпляра.

    Данные экземпляра (пользователи/роли/настройки) обслуживают
    соответствующие разделы ядра, привязанные к ``nav_id``.
    """
    router = APIRouter(prefix="/webapp", tags=["webapp"])

    async def _session(request: Request):
        gen = request.app.state.auth.get_session().__aiter__()
        session: AsyncSession = await gen.__anext__()
        try:
            yield session
        finally:
            await gen.aclose()

    async def _can_edit(request: Request, session: AsyncSession, nav_id: int) -> bool:
        """Править стартовую карточку: админ экземпляра (его пользователь с ролью
        admin) или суперадмин корня для корневого webapp."""
        if manager is None:
            return False
        user = await manager.resolve_user(session, request)
        if user is None:
            return False
        if nav_id == ROOT_NAV_ID:
            return getattr(user, "role", "") == "admin" and int(getattr(user, "nav_id", 0) or 0) == 0
        # пользователь этого экземпляра с ролью admin
        return int(getattr(user, "nav_id", 0) or 0) == nav_id and getattr(user, "role", "") == "admin"

    @router.get("/meta")
    async def meta() -> dict[str, object]:
        return {
            "module": MODULE_NAME,
            "title": TITLE,
            "version": VERSION,
            "description": DESCRIPTION,
            "root_nav_id": ROOT_NAV_ID,
            "menu": MENU,
        }

    @router.get("/landing")
    async def get_landing(
        request: Request,
        nav_id: int = Query(0, description="nav_id экземпляра webapp (0 — корневой)"),
        session: AsyncSession = Depends(_session),  # noqa: B008
    ) -> dict[str, Any]:
        card_id, module = await landing_nav_id(session, nav_id)
        return {
            "nav_id": nav_id,
            "landing_nav_id": card_id,
            "landing_module": module,
            "cards": await _cards(session, nav_id),
            "can_edit": await _can_edit(request, session, nav_id),
        }

    @router.put("/landing")
    async def put_landing(
        request: Request,
        payload: dict[str, Any],
        session: AsyncSession = Depends(_session),  # noqa: B008
    ) -> Any:
        nav_id = int(payload.get("nav_id") or 0)
        if not await _can_edit(request, session, nav_id):
            return JSONResponse(status_code=403, content={"detail": "Нет прав на изменение"})
        card = payload.get("landing_nav_id")
        card_id = int(card) if card not in (None, "", 0, "0") else None
        if card_id is not None:
            valid = {c["id"] for c in await _cards(session, nav_id)}
            if card_id not in valid:
                return JSONResponse(status_code=400, content={"detail": "Карточка не из этого экземпляра"})
        await set_landing(session, nav_id, card_id)
        card_id2, module2 = await landing_nav_id(session, nav_id)
        return {"ok": True, "nav_id": nav_id, "landing_nav_id": card_id2, "landing_module": module2}

    # ---- вход суперадмина корня в дочернее приложение (как admin экземпляра) ----

    #: cookie с токеном админа корня — чтобы «Выйти» вернуло в его сессию
    ENTER_BACKUP_COOKIE = "nc_webapp_backup_token"
    #: cookie контекста экземпляра (её читает manager.request_nav_id)
    ENTER_WEBAPP_COOKIE = "nc_webapp_id"

    async def _root_admin(request: Request, session: AsyncSession) -> Any:
        """Корневой суперадмин (роль admin, nav_id=0) или None."""
        if manager is None:
            return None
        user = await manager.resolve_user(session, request)
        if user is None:
            return None
        if getattr(user, "role", "") != "admin" or int(getattr(user, "nav_id", 0) or 0) != 0:
            return None
        return user

    @router.post("/{nav_id}/enter")
    async def enter(
        nav_id: int,
        request: Request,
        session: AsyncSession = Depends(_session),  # noqa: B008
    ) -> Any:
        """Войти в дочернее приложение как его суперадмин (только корневой суперадмин).

        Создаёт (если нет) пользователя-админа экземпляра webapp (nav_id) и
        открывает его сессию; в cookie контекста — id экземпляра, чтобы
        навигатор/пользователи/роли/настройки открывались у этого приложения.
        """
        from neurocad_dev.back.auth.models import User
        from neurocad_dev.back.nav.models import NavNode
        from neurocad_dev.back.nav.roles import RoleService
        from neurocad_dev.utils.security import create_access_token

        admin = await _root_admin(request, session)
        if admin is None:
            return JSONResponse(status_code=403, content={"detail": "Только суперадмин корня"})
        if nav_id <= 0:
            return JSONResponse(status_code=400, content={"detail": "Некорректный экземпляр"})
        node = await session.get(NavNode, nav_id)
        if node is None or node.is_delete or getattr(node, "module", None) != "webapp":
            return JSONResponse(status_code=404, content={"detail": "Экземпляр приложения не найден"})

        # админ экземпляра: ищем существующего role=admin с nav_id=nav_id, иначе создаём
        from sqlalchemy import select as _select

        target = (
            await session.execute(
                _select(User).where(User.nav_id == nav_id, User.role == "admin").order_by(User.id)
            )
        ).scalars().first()
        if target is None:
            base = (("admin" if nav_id == 0 else f"admin{nav_id}") or "admin")[:32]
            username = base
            n = 2
            while (await session.execute(_select(User.id).where(User.nav_id == nav_id, User.username == username))).first() is not None:
                username = f"{base[:28]}{n}"
                n += 1
            email = f"{username}@{('webapp-' + str(nav_id))}.local"
            target = User(
                nav_id=nav_id, email=email, username=username, password_hash=None,
                role="admin", is_verified=True, is_active=True, is_preset=True,
            )
            session.add(target)
            await session.commit()
            await session.refresh(target)
        # у экземпляра должны быть системные роли
        try:
            await RoleService(session, nav_id).ensure_system_roles()
        except Exception:  # noqa: BLE001
            pass

        current_token = manager.token_from_request(request) if hasattr(manager, "token_from_request") else None
        if current_token is None:
            current_token = request.cookies.get(manager.settings.cookie_name) or ""
        auth = manager.auth_service(session, nav_id)
        info = await auth.start_session(
            target, remember=True, user_agent=request.headers.get("user-agent"),
            ip=(request.headers.get("x-forwarded-for", "").split(",")[0].strip() or None),
            provider="webapp-enter",
        )
        await session.commit()  # start_session добавляет сессию — коммит на вызывающем
        token = create_access_token(str(target.id), manager.settings.secret_key,
                                    expires_in=info.max_age, sid=info.sid, imp_by=admin.id)

        resp = JSONResponse({
            "ok": True, "nav_id": nav_id, "title": node.name, "domain": node.domain,
            "user_id": target.id, "username": target.username,
        })
        manager.set_session_cookie(resp, token, info.max_age)
        if current_token:
            resp.set_cookie(ENTER_BACKUP_COOKIE, current_token, max_age=60 * 60 * 24 * 30,
                            httponly=True, samesite="lax", path="/")
        resp.set_cookie(ENTER_WEBAPP_COOKIE, str(nav_id), max_age=60 * 60 * 24 * 30,
                        httponly=True, samesite="lax", path="/")
        return resp

    @router.post("/exit")
    async def exit_webapp(
        request: Request,
        session: AsyncSession = Depends(_session),  # noqa: B008
    ) -> Any:
        """Выйти из дочернего приложения — вернуться в сессию админа корня."""
        from neurocad_dev.back.auth.models import User
        from neurocad_dev.utils.security import decode_access_token

        backup = request.cookies.get(ENTER_BACKUP_COOKIE) or ""
        if not backup:
            # не в режиме входа — просто снимаем контекст
            resp = JSONResponse({"ok": True, "exited": False})
            resp.delete_cookie(ENTER_WEBAPP_COOKIE, path="/")
            return resp
        try:
            payload = decode_access_token(backup, manager.settings.secret_key)
        except Exception:  # noqa: BLE001
            resp = JSONResponse({"ok": True, "exited": False})
            resp.delete_cookie(ENTER_WEBAPP_COOKIE, path="/")
            resp.delete_cookie(ENTER_BACKUP_COOKIE, path="/")
            return resp
        sub = payload.get("sub")
        admin = await session.get(User, int(sub)) if sub and str(sub).isdigit() else None
        if admin is None or (admin.role or "") != "admin":
            resp = JSONResponse({"ok": True, "exited": False})
            resp.delete_cookie(ENTER_WEBAPP_COOKIE, path="/")
            resp.delete_cookie(ENTER_BACKUP_COOKIE, path="/")
            return resp
        user = await manager.auth_service(session, 0).resolve_token(backup)
        if user is None:
            resp = JSONResponse({"detail": "Сессия администратора истекла"}, status_code=401)
            resp.delete_cookie(ENTER_WEBAPP_COOKIE, path="/")
            resp.delete_cookie(ENTER_BACKUP_COOKIE, path="/")
            return resp

        resp = JSONResponse({"ok": True, "exited": True, "admin": admin.email})
        manager.set_session_cookie(resp, backup, 60 * 60 * 24 * 30)
        resp.delete_cookie(ENTER_WEBAPP_COOKIE, path="/")
        resp.delete_cookie(ENTER_BACKUP_COOKIE, path="/")
        return resp

    return router
