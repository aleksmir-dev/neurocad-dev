# neurocad_dev/back/nav/router.py

"""``/nav`` — the catalogue of cards, and ``/core`` — module catalogue for superadmins.

Reading works for guests too (shared space only); writing needs a session,
and editing a card needs ownership. Opening a card goes through
``GET /nav/{id}``: it returns the card and its children, and the module itself
decides what a visitor may do inside.

    GET    /nav/tree?space=personal|shared
    GET    /nav/folders?exclude={id}   folders for the "move to…" select
    POST   /nav
    GET    /nav/{id}
    PATCH  /nav/{id}
    PUT    /nav/{id}/move          change the parent (root when ``null``)
    DELETE /nav/{id}
    POST   /nav/{id}/restore
    POST   /nav/{id}/share        (superadmin / owner)
    GET    /core/modules          (superadmin)
    GET    /core/roles            (superadmin)
    POST   /core/roles            create a role
    PATCH  /core/roles/{id}       rename a role
    DELETE /core/roles/{id}       delete a role that nobody uses
    PUT    /core/roles/{id}/rights
    DELETE /core/roles/{id}/rights/{module}
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import User
from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.nav.models import NavModule
from neurocad_dev.back.nav.roles import RoleService
from neurocad_dev.back.nav.service import NavService, Viewer
from neurocad_dev.back.schemas import (
    ModuleOut,
    NavCreateIn,
    NavFolderOut,
    NavMoveIn,
    NavCardRoleIn,
    NavShareIn,
    NavTreeOut,
    NavUpdateIn,
    RoleCreateIn,
    RoleOut,
    RoleRightIn,
    RoleUpdateIn,
    SimpleOk,
    TrashOut,
)

__all__ = ["build_router"]


def build_router(manager: AuthManager) -> APIRouter:
    router = APIRouter(tags=["nav"])

    def nav(session: AsyncSession = Depends(manager.get_session)) -> NavService:  # noqa: B008
        return manager.nav_service(session)

    def roles(session: AsyncSession = Depends(manager.get_session)) -> RoleService:  # noqa: B008
        return manager.role_service(session)

    # ---- tree ---------------------------------------------------------

    @router.get("/nav/tree", response_model=NavTreeOut)
    async def tree(
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        space: str = Query("personal"),
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        items = await svc.tree(who, space)
        return {
            "space": space if space in who.spaces else who.spaces[0],
            "spaces": list(who.spaces),
            "is_guest": not who.is_authenticated,
            "items": items,
        }

    @router.post("/nav", status_code=201)
    async def create(
        payload: NavCreateIn,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        return await svc.create(
            who,
            name=payload.name,
            module=payload.module,
            parent_id=payload.parent_id,
            card_type=payload.card_type,
            description=payload.description,
            icon=payload.icon,
            config=payload.config,
            sort_order=payload.sort_order,
        )

    @router.get("/nav/trash", response_model=TrashOut)
    async def trash(
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        limit: int = Query(50, ge=1, le=200),
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        """Deleted cards of the viewer's own tree — restore or ignore them."""
        return {"items": await svc.trashed(who, limit)}

    @router.get("/nav/folders", response_model=list[NavFolderOut])
    async def folders(
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        exclude: int | None = Query(None, description="карточку исключить вместе с потомками"),
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> list[dict[str, Any]]:
        """Folders of the viewer's tree for the "move to…" select."""
        return await svc.folders(who, exclude)

    @router.get("/nav/{nav_id}")
    async def get_node(
        nav_id: int,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        return await svc.node(nav_id, who)

    @router.patch("/nav/{nav_id}")
    async def update(
        nav_id: int,
        payload: NavUpdateIn,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        return await svc.update(who, nav_id, **payload.model_dump(exclude_unset=True))

    @router.put("/nav/{nav_id}/move")
    async def move(
        nav_id: int,
        payload: NavMoveIn,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        """Move a card or a folder to another folder (or to the top level)."""
        return await svc.update(who, nav_id, parent_id=payload.parent_id)

    @router.delete("/nav/{nav_id}", response_model=SimpleOk)
    async def delete(
        nav_id: int,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> SimpleOk:
        await svc.delete(who, nav_id)
        return SimpleOk()

    @router.post("/nav/{nav_id}/restore")
    async def restore(
        nav_id: int,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        return await svc.restore(who, nav_id)

    @router.get("/nav/{nav_id}/roles")
    async def card_roles(
        nav_id: int,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> list[dict[str, Any]]:
        """Роли, которым открыта карточка (владелец или суперадмин)."""
        return await svc.card_roles(nav_id, who)

    @router.put("/nav/{nav_id}/roles")
    async def card_role_set(
        nav_id: int,
        payload: NavCardRoleIn,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        """Разрешить роль на карточке: usuario этой роли видит экземпляр."""
        return await svc.set_card_role(
            who, nav_id, payload.role, can_read=payload.can_read, can_write=payload.can_write
        )

    @router.delete("/nav/{nav_id}/roles/{role_code}")
    async def card_role_remove(
        nav_id: int,
        role_code: str,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        await svc.remove_card_role(who, nav_id, role_code)
        return {"status": "ok"}

    @router.post("/nav/{nav_id}/share")
    async def share(
        nav_id: int,
        payload: NavShareIn,
        who: Viewer = Depends(manager.viewer()),  # noqa: B008
        svc: NavService = Depends(nav),  # noqa: B008
    ) -> dict[str, Any]:
        return await svc.set_shared(who, nav_id, payload.shared)

    # ---- module catalogue (superadmin) ---------------------------------

    @router.get("/core/modules", response_model=list[ModuleOut])
    async def modules(
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> list[ModuleOut]:
        rows = (await session.execute(select(NavModule).order_by(NavModule.name))).scalars().all()
        return [
            ModuleOut(
                name=row.name,
                title=row.title,
                version=row.version,
                description=row.description,
                is_present=row.is_present,
            )
            for row in rows
        ]

    @router.post("/core/roles", response_model=RoleOut, status_code=201)
    async def create_role(
        payload: RoleCreateIn,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        svc: RoleService = Depends(roles),  # noqa: B008
    ) -> dict[str, Any]:
        return await svc.create(code=payload.code, title=payload.title, description=payload.description)

    @router.patch("/core/roles/{role_id}", response_model=list[RoleOut])
    async def update_role(
        role_id: int,
        payload: RoleUpdateIn,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        svc: RoleService = Depends(roles),  # noqa: B008
    ) -> list[dict[str, Any]]:
        return await svc.update(role_id, title=payload.title, description=payload.description)

    @router.delete("/core/roles/{role_id}", response_model=list[RoleOut])
    async def delete_role(
        role_id: int,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        svc: RoleService = Depends(roles),  # noqa: B008
    ) -> list[dict[str, Any]]:
        return await svc.delete(role_id)

    @router.get("/core/roles", response_model=list[RoleOut])
    async def list_roles(
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        svc: RoleService = Depends(roles),  # noqa: B008
    ) -> list[dict[str, Any]]:
        return await svc.list_roles()

    @router.put("/core/roles/{role_id}/rights", response_model=list[RoleOut])
    async def set_right(
        role_id: int,
        payload: RoleRightIn,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        svc: RoleService = Depends(roles),  # noqa: B008
    ) -> list[dict[str, Any]]:
        await svc.set_right(role_id, payload.module, can_read=payload.can_read, can_write=payload.can_write)
        return await svc.list_roles()

    @router.delete("/core/roles/{role_id}/rights/{module}", response_model=list[RoleOut])
    async def remove_right(
        role_id: int,
        module: str,
        admin: User = Depends(manager.current_admin()),  # noqa: B008
        svc: RoleService = Depends(roles),  # noqa: B008
    ) -> list[dict[str, Any]]:
        await svc.remove_right(role_id, module)
        return await svc.list_roles()

    return router
