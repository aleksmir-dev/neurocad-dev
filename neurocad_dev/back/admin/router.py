# neurocad_dev/back/admin/router.py

"""/admin — user management (admin role only)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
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
    router = APIRouter(prefix="/admin", tags=["admin"])

    def service(session: AsyncSession):
        return manager.admin_service(session)

    @router.get("/stats", response_model=AdminStatsOut)
    async def stats(admin: User = Depends(manager.current_admin()), session: AsyncSession = Depends(manager.get_session)) -> AdminStatsOut:
        return AdminStatsOut(**await service(session).stats())

    @router.get("/users", response_model=PageOut)
    async def list_users(
        admin: User = Depends(manager.current_admin()),
        session: AsyncSession = Depends(manager.get_session),
        search: str = Query("", max_length=120),
        role: str = Query("", pattern="^(admin|user)?$"),
        status: str = Query("", pattern="^(active|blocked|unverified)?$"),
        limit: int = Query(20, ge=1, le=200),
        offset: int = Query(0, ge=0),
    ) -> PageOut:
        items, total = await service(session).list_users(
            search=search, role=role, status=status, limit=limit, offset=offset
        )
        return PageOut(items=items, total=total, limit=limit, offset=offset)

    @router.post("/users", status_code=201)
    async def create_user(payload: AdminCreateUserIn, admin: User = Depends(manager.current_admin()), session: AsyncSession = Depends(manager.get_session)) -> dict[str, Any]:
        return await service(session).create_user(
            email=payload.email,
            username=payload.username,
            password=payload.password,
            role=payload.role,
        )

    @router.patch("/users/{user_id}")
    async def update_user(
        user_id: int, payload: AdminUpdateUserIn, admin: User = Depends(manager.current_admin()), session: AsyncSession = Depends(manager.get_session)
    ) -> dict[str, Any]:
        return await service(session).update_user(
            admin,
            user_id,
            role=payload.role,
            is_active=payload.is_active,
            is_verified=payload.is_verified,
        )

    @router.delete("/users/{user_id}")
    async def delete_user(user_id: int, admin: User = Depends(manager.current_admin()), session: AsyncSession = Depends(manager.get_session)) -> dict[str, bool]:
        await service(session).delete_user(admin, user_id)
        return {"ok": True}

    @router.post("/users/{user_id}/reset-password", response_model=AdminResetPasswordOut)
    async def reset_password(user_id: int, admin: User = Depends(manager.current_admin()), session: AsyncSession = Depends(manager.get_session)) -> AdminResetPasswordOut:
        return AdminResetPasswordOut(temporary_password=await service(session).reset_password(user_id))

    # ---- settings -----------------------------------------------------

    @router.get("/settings", response_model=SettingsOut)
    async def get_settings(
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        """Everything the settings page needs; secrets come back as ``has_value``."""
        return await service(session).settings_view()

    @router.patch("/settings", response_model=SettingsOut)
    async def update_settings(
        payload: SettingsUpdateIn,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        return await service(session).update_settings(dict(payload.values))

    @router.delete("/settings/{key}", response_model=SettingsOut)
    async def reset_setting(
        key: str,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        """Drop the stored value so ``.env`` applies again."""
        return await service(session).reset_setting(key)

    return router
