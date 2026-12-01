"""Roles and per-module rights.

A role may read/write a module only if a row exists for it in
``nc_role_modules``; **no row means no access**. Users get a role by code in
``nc_users.role``. ``guest`` is the role of a request without a session — it
is not tied to a user row.

``admin`` is the superadmin role: it bypasses the table and may do anything.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.nav.models import ROLE_ADMIN, ROLE_USER, SYSTEM_ROLES, Role, RoleModule

__all__ = ["RoleService", "Access"]


class Access:
    """What a viewer may do with one nav node."""

    __slots__ = ("can_read", "can_write", "is_owner", "is_superadmin")

    def __init__(self, *, can_read: bool, can_write: bool, is_owner: bool, is_superadmin: bool) -> None:
        self.can_read = can_read
        self.can_write = can_write
        self.is_owner = is_owner
        self.is_superadmin = is_superadmin

    @property
    def can_edit(self) -> bool:
        """Property changes (rename, move, delete, config).

        Only the owner edits, and — for shared nodes — only a superadmin,
        because shared subtrees belong to the superadmin's tree.
        """
        return self.is_owner and (self.can_write or self.is_superadmin)

    def __repr__(self) -> str:  # pragma: no cover - debug helper
        return (
            f"<Access read={self.can_read} write={self.can_write} "
            f"owner={self.is_owner} superadmin={self.is_superadmin}>"
        )


class RoleService:
    """Reads roles and keeps the system ones present."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def ensure_system_roles(self) -> None:
        existing = {
            code for code in (await self.session.execute(select(Role.code))).scalars().all()
        }
        for code, title in SYSTEM_ROLES:
            if code not in existing:
                self.session.add(Role(code=code, title=title, is_system=True))
        await self.session.commit()

    async def role(self, code: str) -> Role | None:
        stmt = select(Role).where(Role.code == (code or ROLE_USER), Role.is_delete.is_(False))
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def rights(self, role_code: str) -> dict[str, tuple[bool, bool]]:
        """``{module: (can_read, can_write)}`` for a role code."""
        stmt = (
            select(RoleModule.module, RoleModule.can_read, RoleModule.can_write)
            .join(Role, Role.id == RoleModule.role_id)
            .where(Role.code == role_code, Role.is_delete.is_(False))
        )
        return {module: (bool(r), bool(w)) for module, r, w in (await self.session.execute(stmt))}

    async def can_access(self, role_code: str, module: str | None, *, write: bool = False) -> bool:
        """Superadmin always; others only through an explicit right."""
        if role_code == ROLE_ADMIN:
            return True
        if not module:
            # plain link cards need no module right
            return True
        right = (await self.rights(role_code)).get(module)
        if right is None:
            return False
        return right[1] if write else right[0]

    # ---- admin API ----------------------------------------------------

    async def list_roles(self) -> list[dict[str, Any]]:
        roles = (await self.session.execute(select(Role).where(Role.is_delete.is_(False)).order_by(Role.id))).scalars().all()
        return [
            {
                "id": role.id,
                "code": role.code,
                "title": role.title,
                "is_system": role.is_system,
                "rights": [
                    {"module": right.module, "can_read": right.can_read, "can_write": right.can_write}
                    for right in sorted(role.rights, key=lambda r: r.module)
                ],
            }
            for role in roles
        ]

    async def set_right(self, role_id: int, module: str, *, can_read: bool, can_write: bool) -> None:
        role = await self.session.get(Role, role_id)
        if role is None:
            raise KeyError(role_id)
        stmt = select(RoleModule).where(RoleModule.role_id == role_id, RoleModule.module == module)
        right = (await self.session.execute(stmt)).scalar_one_or_none()
        if right is None:
            right = RoleModule(role_id=role_id, module=module)
            self.session.add(right)
        right.can_read = can_read
        right.can_write = can_write and can_read
        await self.session.commit()

    async def remove_right(self, role_id: int, module: str) -> None:
        stmt = select(RoleModule).where(RoleModule.role_id == role_id, RoleModule.module == module)
        right = (await self.session.execute(stmt)).scalar_one_or_none()
        if right is not None:
            await self.session.delete(right)
            await self.session.commit()

