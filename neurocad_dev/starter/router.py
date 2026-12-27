# neurocad_dev/starter/router.py

"""Starter endpoints: the module menu and the shapes the bundled UI calls.

The starter is deliberately thin. It does **not** own product features — a chat
is a module in the project (``app/core/chat``), the navigator and roles are the
platform's own. What is left here is:

1. **Menu** — ``/api/menu`` turns the module catalogue into sidebar entries:
   one module is one item, the navigator is always first. This is how the UI
   learns about modules without a registry file.
2. **Adapters** — the handful of URLs the bundled UI forms call
   (``/auth/custom-login`` …). They forward to the built-in ``/auth/*`` service
   and never re-implement its rules: one auth path, many shapes.
"""

from __future__ import annotations

import json
import time
from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import User
from neurocad_dev.back.auth.service import AuthService
from neurocad_dev.back.auth.utils import client_ip, session_id_from_token
from neurocad_dev.back.errors import AuthError
from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.nav.service import Viewer
from neurocad_dev.back.settings_store import SettingsStore
from neurocad_dev.back.users.repository import user_public

__all__ = ["NAVIGATOR_ITEM", "build_starter_router"]

#: The navigator is not a business module; it is the catalogue itself.
NAVIGATOR_ITEM = {"key": "navigator", "title": "Навигатор", "path": "/navigator", "icon": "compass"}


def _json_error(status: int, message: str, **extra: Any) -> JSONResponse:
    """The shape the bundled UI reads: ``{"detail": "<text>", ...flags}``."""
    return JSONResponse(status_code=status, content={"detail": message, **extra})


async def _form_or_json(request: Request) -> dict[str, Any]:
    if request.headers.get("content-type", "").startswith("application/json"):
        try:
            body = await request.json()
            return body if isinstance(body, dict) else {}
        except (json.JSONDecodeError, ValueError):
            return {}
    return dict(await request.form())


def build_starter_router(manager: AuthManager) -> APIRouter:
    """Menu + form adapters, bound to the app's ``AuthManager``."""
    settings = manager.settings
    router = APIRouter(tags=["starter"])

    async def svc(session: AsyncSession, request: Request | None = None) -> AuthService:
        nav_id = await manager.request_nav_id(session, request) if request is not None else 0
        return manager.auth_service(session, nav_id)

    async def me(request: Request, session: AsyncSession) -> User | None:
        return await manager.resolve_user(session, request)

    async def require_me(request: Request, session: AsyncSession) -> User:
        user = await me(request, session)
        if user is None:
            raise AuthError("Требуется вход в систему", code="not_authenticated") from None
        return user

    # =================================================================
    # Menu: one module = one sidebar item, the navigator is always first
    # =================================================================

    @router.get("/api/menu")
    async def menu(
        request: Request,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        user = await me(request, session)
        nav = manager.nav_service(session)
        # гостю навигатор можно выключить (app.guest_nav=false): тогда вместо
        # него — посадочные страницы (HTML-страницы со slug), доступные гостю
        store = SettingsStore(session, settings)
        guest_nav = bool(await store.get("app.guest_nav"))
        home_path = str(await store.get("app.home_path") or "")
        # персональная стартовая страница вошедшего важнее глобальной app.home_path
        if user is not None:
            personal_home = str(getattr(user.profile, "home_path", None) or "").strip() if user.profile else ""
            if personal_home:
                home_path = personal_home
        if user is None and not guest_nav:
            guest_items: list[dict[str, Any]] = []
            try:
                from neurocad_dev.blog.router import landing_items as _landing

                guest_items = await _landing(session, manager, Viewer(None))
            except Exception:  # noqa: BLE001 — blog необязателен
                guest_items = []
            # главная посадочная (с чего начинать гостю на «/»): карточка со
            # slug «landing», а не просто первая в списке меню (первой может
            # быть любая новая/пустая страница)
            guest_home = next(
                (g["path"] for g in guest_items if g.get("slug") == "landing"),
                guest_items[0]["path"] if guest_items else "",
            )
            return {
                "items": [],
                "guest": guest_items,
                "guest_home": guest_home,
                "admin": [],
                "user": None,
                "home": home_path,
            }
        items: list[dict[str, Any]] = [dict(NAVIGATOR_ITEM)]
        seen: set[str] = set()
        for module in await nav.available_modules(Viewer(user)):
            name = module["name"]
            if name in seen:
                continue
            seen.add(name)
            # Экран модуля живёт в оболочке по адресу /<имя>, если модуль объявил
            # его (см. каталог модулей); /module/<имя> — запасной путь.
            entry = {
                "key": name,
                "title": module.get("title") or name,
                "path": module.get("ui_path") or f"/module/{name}",
                "icon": module.get("icon") or "module",
            }
            if module.get("in_menu"):
                entry["in_menu"] = True
            if module.get("has_settings"):
                entry["has_settings"] = True
            # объявление меню модуля (MENU в module.py) — индивидуальное левое
            # меню экрана-экземпляра этого модуля
            decl = module.get("menu")
            if isinstance(decl, list) and decl:
                entry["menu"] = decl
            items.append(entry)
        admin_items: list[dict[str, Any]] = []
        if user is not None and user.role == "admin":
            admin_items = [
                {"key": "roles", "title": "Роли", "path": "/roles", "icon": "shield"},
                {"key": "users", "title": "Пользователи", "path": "/users", "icon": "users"},
                {"key": "settings", "title": "Настройки", "path": "/settings", "icon": "sliders"},
            ]
        return {
            "items": items,
            "admin": admin_items,
            "user": user_public(user) if user is not None else None,
            "home": home_path,
        }

    # =================================================================
    # Adapters for the bundled forms (same rules, other shapes)
    # =================================================================

    @router.post("/api/auth/custom-login")
    async def custom_login(
        request: Request,
        response: Response,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> Any:
        # Form body parsed by hand: the forms post urlencoded fields.
        form = await request.form()
        try:
            info = await (await svc(session, request)).login(
                str(form.get("username") or ""),
                str(form.get("password") or ""),
                remember=True,
                user_agent=request.headers.get("user-agent"),
                ip=client_ip(request),
            )
        except AuthError as exc:
            return _json_error(exc.status_code, exc.message)
        manager.set_session_cookie(response, info.token, info.max_age)
        return {"status": "ok"}

    @router.post("/api/auth/custom-register")
    async def custom_register(
        request: Request,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> Any:
        form = await request.form()
        email = str(form.get("email") or "").strip().lower()
        # The form has no separate username: derive a unique one from the local
        # part so the account is complete (the UI never shows it).
        username = await _free_username(session, email)
        try:
            await (await svc(session, request)).register(
                email=email,
                username=username,
                password=str(form.get("password") or ""),
                display_name=None,
                captcha_id=str(form.get("captcha_id") or "") or None,
                captcha_answer=str(form.get("captcha_answer") or "") or None,
                captcha_token=None,
                ip=client_ip(request),
            )
        except AuthError as exc:
            return _json_error(exc.status_code, exc.message)
        return {"status": "ok"}

    @router.get("/api/me/status")
    async def me_status(
        request: Request,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> Any:
        user = await me(request, session)
        if user is None:
            return _json_error(401, "Требуется вход в систему")
        payload: dict[str, Any] = {
            "id": user.id,
            "email": user.email,
            "username": user.username,
            "role": user.role,
            "is_superuser": user.role == "admin",
            "is_verified": user.is_verified,
        }
        # проектные провайдеры дополняют ответ (тариф: plan/pro_until/...)
        for provider in getattr(manager, "status_providers", ()) or ():
            try:
                extra = await provider(session, user)
            except Exception:  # noqa: BLE001 — статус не должен падать из-за тарифа
                continue
            if isinstance(extra, dict):
                payload.update(extra)
        return payload

    @router.get("/api/auth/oauth/available")
    async def oauth_available(
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> Any:
        """OAuth-способы входа, зарегистрированные модулями (реестр провайдеров)."""
        from neurocad_dev.back.auth.providers import get_registry

        out = []
        for p in await get_registry().enabled_async(session):
            if getattr(p, "kind", "") != "oauth":
                continue
            url = p.start_url or f"/api/auth/providers/{p.name}/start"
            out.append({"provider": p.name, "url": url})
        return {"providers": out}

    @router.post("/api/auth/change-password")
    async def change_password(
        request: Request,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> Any:
        user = await require_me(request, session)
        body = await _form_or_json(request)
        keep = session_id_from_token(manager.token_from_request(request), settings.secret_key)
        try:
            await (await svc(session, request)).change_password(
                user,
                str(body.get("current_password") or body.get("old_password") or ""),
                str(body.get("new_password") or body.get("newPassword") or ""),
                keep_sid=keep,
            )
        except AuthError as exc:
            return _json_error(exc.status_code, exc.message)
        return {"status": "ok"}

    @router.post("/api/auth/forgot-password")
    async def forgot_password(
        request: Request,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> Any:
        body = await _form_or_json(request)
        try:
            await (await svc(session, request)).request_password_reset(
                str(body.get("email") or ""),
                ip=client_ip(request),
                captcha_id=str(body.get("captcha_id") or "") or None,
                captcha_answer=str(body.get("captcha_answer") or "") or None,
                captcha_token=str(body.get("captcha_token") or "") or None,
            )
        except AuthError as exc:
            return _json_error(exc.status_code, exc.message)
        return {"status": "ok"}

    @router.post("/api/auth/reset-password")
    async def reset_password(
        request: Request,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> Any:
        body = await _form_or_json(request)
        try:
            await (await svc(session, request)).reset_password(
                str(body.get("token") or ""),
                str(body.get("password") or body.get("new_password") or ""),
            )
        except AuthError as exc:
            return _json_error(exc.status_code, exc.message)
        return {"status": "ok"}

    @router.post("/api/auth/verify")
    async def verify(
        request: Request,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> Any:
        body = await _form_or_json(request)
        try:
            await (await svc(session, request)).verify_email(str(body.get("token") or ""))
        except AuthError as exc:
            return _json_error(exc.status_code, exc.message)
        return {"status": "ok"}

    @router.get("/api/captcha")
    async def captcha(
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> Any:
        """Captcha as the bundled register form expects it (``id`` + question)."""
        challenge = await manager.captcha.new_challenge(session)
        return {
            "id": challenge.get("id") or "",
            "question": challenge.get("question") or "",
            "kind": challenge.get("kind") or "math",
            "site_key": challenge.get("site_key"),
        }

    return router


async def _free_username(session: AsyncSession, email: str) -> str:
    """A unique ``username`` derived from the email local part (max 32 chars)."""
    raw = (email.split("@", 1)[0] or "user").replace(".", "_").replace("+", "_")
    base = "".join(ch for ch in raw if ch.isalnum() or ch in "_-")[:24] or "user"
    while len(base) < 3:
        base += "user"[: 3 - len(base)]
    candidate = base
    for n in range(1, 1000):
        taken = (
            await session.execute(select(User.id).where(User.username == candidate))
        ).scalar_one_or_none()
        if taken is None:
            return candidate
        candidate = f"{base[:27]}{n}"
    return f"user{int(time.time())}"
