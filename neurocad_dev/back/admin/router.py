# neurocad_dev/back/admin/router.py

"""/admin — user management (admin role only)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import User
from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.schemas import (
    AdminCreateUserIn,
    AdminResetPasswordOut,
    AdminStatsOut,
    AdminUpdateUserIn,
    PageOut,
    SettingsOut,
    SettingsUpdateIn,
)

__all__ = ["build_router"]


def build_router(manager: AuthManager) -> APIRouter:
    router = APIRouter(prefix="/api/admin", tags=["admin"])

    async def service(session: AsyncSession, request: Request | None = None):
        nav_id = await manager.request_nav_id(session, request) if request is not None else 0
        return manager.admin_service(session, nav_id)

    @router.get("/stats", response_model=AdminStatsOut)
    async def stats(request: Request, admin: User = Depends(manager.current_admin()), session: AsyncSession = Depends(manager.get_session)) -> AdminStatsOut:
        return AdminStatsOut(**await (await service(session, request)).stats())

    @router.get("/users", response_model=PageOut)
    async def list_users(request: Request, admin: User = Depends(manager.current_admin()),
        session: AsyncSession = Depends(manager.get_session),
        search: str = Query("", max_length=120),
        role: str = Query("", pattern="^(admin|user)?$"),
        status: str = Query("", pattern="^(active|blocked|unverified)?$"),
        limit: int = Query(20, ge=1, le=200),
        offset: int = Query(0, ge=0),) -> PageOut:
        items, total = await (await service(session, request)).list_users(
            search=search, role=role, status=status, limit=limit, offset=offset
        )
        return PageOut(items=items, total=total, limit=limit, offset=offset)

    @router.post("/users", status_code=201)
    async def create_user(request: Request, payload: AdminCreateUserIn, admin: User = Depends(manager.current_admin()), session: AsyncSession = Depends(manager.get_session)) -> dict[str, Any]:
        return await (await service(session, request)).create_user(
            email=payload.email,
            username=payload.username,
            password=payload.password,
            role=payload.role,
        )

    @router.patch("/users/{user_id}")
    async def update_user(request: Request, user_id: int, payload: AdminUpdateUserIn, admin: User = Depends(manager.current_admin()), session: AsyncSession = Depends(manager.get_session)) -> dict[str, Any]:
        return await (await service(session, request)).update_user(
            admin,
            user_id,
            role=payload.role,
            is_active=payload.is_active,
            is_verified=payload.is_verified,
        )

    @router.delete("/users/{user_id}")
    async def delete_user(request: Request, user_id: int, admin: User = Depends(manager.current_admin()), session: AsyncSession = Depends(manager.get_session)) -> dict[str, bool]:
        await (await service(session, request)).delete_user(admin, user_id)
        return {"ok": True}

    @router.post("/users/{user_id}/reset-password", response_model=AdminResetPasswordOut)
    async def reset_password(request: Request, user_id: int, admin: User = Depends(manager.current_admin()), session: AsyncSession = Depends(manager.get_session)) -> AdminResetPasswordOut:
        return AdminResetPasswordOut(temporary_password=await (await service(session, request)).reset_password(user_id))

    # ---- settings -----------------------------------------------------

    @router.get("/settings", response_model=SettingsOut)
    async def get_settings(
        request: Request,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        """Everything the settings page needs; secrets come back as ``has_value``."""
        return await (await service(session, request)).settings_view()

    @router.patch("/settings", response_model=SettingsOut)
    async def update_settings(
        request: Request,
        payload: SettingsUpdateIn,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        return await (await service(session, request)).update_settings(dict(payload.values))

    @router.delete("/settings/{key}", response_model=SettingsOut)
    async def reset_setting(
        request: Request,
        key: str,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        """Drop the stored value so ``.env`` applies again."""
        return await (await service(session, request)).reset_setting(key)

    return router
