# neurocad_dev/back/profile/router.py

"""/profile — the signed-in user's own data."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import User
from neurocad_dev.back.errors import Conflict, NotFound
from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.schemas import AccountUpdateIn, ProfileUpdateIn
from neurocad_dev.back.users.repository import user_public

__all__ = ["build_router"]


def build_router(manager: AuthManager) -> APIRouter:
    router = APIRouter(prefix="/api/profile", tags=["profile"])

    @router.get("")
    async def get_profile(user: User = Depends(manager.current_user())) -> dict[str, Any]:
        return user_public(user)

    @router.patch("")
    async def update_profile(
        payload: ProfileUpdateIn, user: User = Depends(manager.current_user()), session: AsyncSession = Depends(manager.get_session)
    ) -> dict[str, Any]:
        updated = await manager.auth_service(session).update_profile(
            user,
            display_name=payload.display_name,
            phone=payload.phone,
            bio=payload.bio,
            locale=payload.locale,
            timezone=payload.timezone,
            home_path=payload.home_path,
        )
        return user_public(updated)

    @router.patch("/account")
    async def update_account(
        payload: AccountUpdateIn, user: User = Depends(manager.current_user()), session: AsyncSession = Depends(manager.get_session)
    ) -> dict[str, Any]:
        updated = await manager.auth_service(session).update_account(
            user, email=payload.email, username=payload.username
        )
        return user_public(updated)

    @router.delete("/identities/{provider}", status_code=204)
    async def unlink_identity(
        provider: str,
        user: User = Depends(manager.current_user()),
        session: AsyncSession = Depends(manager.get_session),
    ) -> Response:
        """Detach a social account — unless it is the only way to sign in."""
        identity = next((i for i in user.identities if i.provider == provider), None)
        if identity is None:
            raise NotFound("Этот аккаунт не привязан")
        if not user.password_hash and len(user.identities) <= 1:
            raise Conflict(
                "Сначала задайте пароль — иначе войти будет нечем",
                code="last_login_method",
            )
        await session.delete(identity)
        await session.commit()
        return Response(status_code=204)

    return router
