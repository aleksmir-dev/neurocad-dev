# neurocad_dev/back/nav/service.py

"""The nav tree: cards, spaces, sharing and access checks.

Rules (decided with the product owner):

* a card is an *instance* of a module; **everything an instance stores lives
  under its ``nav_id``** — modules own no data;
* ``user_id`` is the owner (the responsible user) — only the owner edits;
* a superadmin may mark a subtree as **shared** (``is_shared`` set on the node,
  inherited downwards via ``shared_root_id``); everyone whose role may read
  the module then *sees* those cards and may open them, but cannot change
  their properties;
* whether the module itself lets a visitor in (e.g. "no access") is decided by
  the module — we only supply ``nav_id`` and the viewer;
* a guest sees only the shared space and has no personal tree;
* deletion is always soft (``is_delete``), so it can be undone.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import User
from neurocad_dev.back.errors import Conflict, ForbiddenAction, NotFound, ValidationFailed
from neurocad_dev.back.nav.models import (
    ROLE_ADMIN,
    ROLE_GUEST,
    NavModule,
    NavNode,
    nav_place_key,
    utcnow,
)
from neurocad_dev.back.nav.roles import Access, RoleService

__all__ = ["NavService", "Viewer", "SPACE_PERSONAL", "SPACE_SHARED"]

logger = logging.getLogger("neurocad_dev.nav")

SPACE_PERSONAL = "personal"
SPACE_SHARED = "shared"
_CARD_TYPES = ("module", "link")


class Viewer:
    """Who is looking: a user, or a guest without a session."""

    __slots__ = ("is_authenticated", "role", "user", "user_id")

    def __init__(self, user: User | None = None, *, role: str = ROLE_GUEST) -> None:
        self.user = user
        self.user_id = user.id if user is not None else None
        self.is_authenticated = user is not None
        self.role = (user.role if user is not None else role) or ROLE_GUEST

    @property
    def is_superadmin(self) -> bool:
        return self.role == ROLE_ADMIN

    @property
    def spaces(self) -> tuple[str, ...]:
        """Which space switch the UI may offer (guests never get one)."""
        return (SPACE_SHARED,) if not self.is_authenticated else (SPACE_PERSONAL, SPACE_SHARED)

    def __repr__(self) -> str:  # pragma: no cover - debug helper
        return f"<Viewer user={self.user_id} role={self.role}>"


def serialise(node: NavNode, *, access: Access | None = None, children: list[NavNode] | None = None) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": node.id,
        "user_id": node.user_id,
        "parent_id": node.parent_id,
        "module": node.module,
        "card_type": node.card_type,
        "name": node.name,
        "description": node.description,
        "icon": node.icon,
        "sort_order": node.sort_order,
        "is_shared": node.is_shared,
        "shared_root_id": node.shared_root_id,
        "config": json.loads(node.config) if node.config else {},
        "created_at": node.created_at,
        "updated_at": node.updated_at,
    }
    if access is not None:
        data["can_edit"] = access.can_edit
        data["is_owner"] = access.is_owner
    if children is not None:
        data["children"] = children
    return data


class NavService:
    """Reads and mutates the tree, enforcing ownership and sharing rules."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.roles = RoleService(session)

    # ---- reading ------------------------------------------------------

    async def visible_modules(self, viewer: Viewer) -> set[str]:
        """Module names this viewer may read (superadmin: everything)."""
        if viewer.is_superadmin:
            rows = (await self.session.execute(select(NavModule.name))).scalars().all()
            return set(rows)
        rights = await self.roles.rights(viewer.role)
        return {module for module, (can_read, _) in rights.items() if can_read}

    async def tree(self, viewer: Viewer, space: str = SPACE_PERSONAL) -> list[dict[str, Any]]:
        """Top-level cards of the requested space, each with its visible children."""
        if space not in (SPACE_PERSONAL, SPACE_SHARED):
            raise ValidationFailed("Неизвестное пространство", code="unknown_space")
        if space == SPACE_SHARED:
            rows = await self._shared_rows(viewer)
        elif not viewer.is_authenticated:
            rows = []  # a guest has no personal space at all
        else:
            rows = await self._own_rows(viewer)

        modules = await self.visible_modules(viewer)
        allowed = [row for row in rows if self._module_readable(row, modules, viewer)]
        allowed.sort(key=lambda r: (r.sort_order, r.name.lower(), r.id))
        out: list[dict[str, Any]] = []
        for row in allowed:
            out.append(
                serialise(
                    row,
                    access=await self.access(row, viewer),
                    children=await self.children(row, viewer),
                )
            )
        return out

    async def children(self, row: NavNode, viewer: Viewer) -> list[dict[str, Any]]:
        """Readable, not-deleted children of a card (one level)."""
        stmt = (
            select(NavNode)
            .where(NavNode.parent_id == row.id, NavNode.is_delete.is_(False))
            .order_by(NavNode.sort_order, NavNode.name)
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        modules = await self.visible_modules(viewer)
        out: list[dict[str, Any]] = []
        for kid in rows:
            if not self._module_readable(kid, modules, viewer):
                continue
            access = await self.access(kid, viewer)
            if not access.can_read:
                continue
            out.append(serialise(kid, access=access))
        return out

    async def available_modules(self, viewer: Viewer) -> list[dict[str, str]]:
        """Modules this viewer may create a card for (``[{name, title}]``)."""
        if not viewer.is_authenticated:
            return []
        stmt = select(NavModule).where(NavModule.is_present.is_(True)).order_by(NavModule.name)
        rows = (await self.session.execute(stmt)).scalars().all()
        visible = await self.visible_modules(viewer)
        return [
            {"name": row.name, "title": row.title or row.name}
            for row in rows
            if viewer.is_superadmin or row.name in visible
        ]

    async def node(self, nav_id: int, viewer: Viewer) -> dict[str, Any]:
        """One card with its children — the entry point when a card is clicked."""
        row = await self._require(nav_id)
        access = await self.access(row, viewer)
        if not access.can_read:
            raise NotFound("Карточка не найдена")
        kids = (
            await self.session.execute(
                select(NavNode)
                .where(NavNode.parent_id == row.id, NavNode.is_delete.is_(False))
                .order_by(NavNode.sort_order, NavNode.name)
            )
        ).scalars().all()
        children = [serialise(kid, access=await self.access(kid, viewer)) for kid in kids]
        return serialise(row, access=access, children=children)

    async def access(self, row: NavNode, viewer: Viewer) -> Access:
        """Read/edit rights on one node.

        * own paper tree — the owner reads and edits;
        * shared subtree — readable when the role may read the module, never
          editable by a visitor (only the owner edits, and the owner of a
          shared subtree is a superadmin);
        * a plain superadmin — everything.
        """
        is_owner = viewer.user_id is not None and row.user_id == viewer.user_id
        is_public = row.shared_root_id is not None
        writable = await self.roles.can_access(viewer.role, row.module, write=True)

        if not is_public and not is_owner:
            return Access(can_read=False, can_write=False, is_owner=False, is_superadmin=viewer.is_superadmin)
        if is_public and not is_owner and not viewer.is_superadmin:
            readable = await self.roles.can_access(viewer.role, row.module)
            return Access(can_read=readable, can_write=False, is_owner=False, is_superadmin=False)
        return Access(can_read=True, can_write=writable, is_owner=is_owner, is_superadmin=viewer.is_superadmin)

    async def _own_rows(self, viewer: Viewer) -> list[NavNode]:
        """Top-level cards of the personal space (children come with their parent)."""
        stmt = select(NavNode).where(
            NavNode.user_id == viewer.user_id,
            NavNode.is_delete.is_(False),
            NavNode.shared_root_id.is_(None),
            NavNode.parent_id.is_(None),
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def _shared_rows(self, viewer: Viewer) -> list[NavNode]:
        """Shared roots — the whole subtree shows once its root is visible."""
        stmt = select(NavNode).where(
            NavNode.is_delete.is_(False),
            NavNode.shared_root_id == NavNode.id,
        )
        if not viewer.is_superadmin:
            # only the superadmin's shared subtrees are public
            superadmins = select(User.id).where(User.role == ROLE_ADMIN)
            stmt = stmt.where(NavNode.user_id.in_(superadmins))
        return list((await self.session.execute(stmt)).scalars().all())

    def _module_readable(self, row: NavNode, modules: set[str], viewer: Viewer) -> bool:
        if viewer.is_superadmin:
            return True
        if not row.module:
            return True  # a plain link card
        return row.module in modules

    # ---- writing: only the owner ---------------------------------------

    async def create(
        self,
        viewer: Viewer,
        *,
        name: str,
        module: str | None = None,
        parent_id: int | None = None,
        card_type: str = "module",
        description: str | None = None,
        icon: str | None = None,
        config: dict[str, Any] | None = None,
        sort_order: int | None = None,
    ) -> dict[str, Any]:
        if not viewer.is_authenticated:
            raise ForbiddenAction("Гостю нельзя создавать карточки", code="guest_read_only")

        name = (name or "").strip()[:128]
        if not name:
            raise ValidationFailed("Укажите название карточки", code="name_required")
        if card_type not in _CARD_TYPES:
            raise ValidationFailed("Неизвестный тип карточки", code="invalid_card_type")

        if module is not None:
            if not await self.roles.can_access(viewer.role, module):
                raise ForbiddenAction("Нет доступа к этому модулю", code="module_forbidden")
            entry = (await self.session.execute(select(NavModule).where(NavModule.name == module))).scalar_one_or_none()
            if entry is None or not entry.is_present:
                raise ValidationFailed("Модуль не установлен", code="module_missing")

        parent: NavNode | None = None
        if parent_id is not None:
            parent = await self._require(parent_id)
            if parent.user_id != viewer.user_id:
                raise ForbiddenAction("Нельзя добавить карточку в чужое дерево", code="not_your_tree")

        if sort_order is None:
            sort_order = await self._next_sort(viewer.user_id, parent.id if parent else None)

        node = NavNode(
            user_id=viewer.user_id,
            parent_id=parent.id if parent else None,
            module=module,
            card_type=card_type,
            name=name,
            description=(description or None),
            icon=(icon or None),
            config=json.dumps(config, ensure_ascii=False) if config is not None else None,
            sort_order=int(sort_order),
        )
        node.place_key = nav_place_key(node.parent_id)
        self.session.add(node)
        await self._flush_unique(node)
        return serialise(node, access=await self.access(node, viewer))

    async def update(self, viewer: Viewer, nav_id: int, **fields: Any) -> dict[str, Any]:
        node = await self._require(nav_id)
        access = await self.access(node, viewer)
        if not access.can_edit:
            raise ForbiddenAction(
                "Общие карточки нельзя изменять" if node.shared_root_id is not None else "Нет прав на изменение",
                code="read_only",
            )

        if "name" in fields and fields["name"] is not None:
            value = str(fields["name"]).strip()[:128]
            if not value:
                raise ValidationFailed("Укажите название карточки", code="name_required")
            node.name = value
        for key in ("description", "icon"):
            if key in fields and fields[key] is not None:
                setattr(node, key, str(fields[key]).strip() or None)
        if "config" in fields and fields["config"] is not None:
            if not isinstance(fields["config"], dict):
                raise ValidationFailed("config должен быть объектом", code="invalid_config")
            node.config = json.dumps(fields["config"], ensure_ascii=False)
        if "sort_order" in fields and fields["sort_order"] is not None:
            node.sort_order = int(fields["sort_order"])
        if "parent_id" in fields:
            await self._move(node, fields["parent_id"], viewer)

        await self._flush_unique(node)
        return serialise(node, access=await self.access(node, viewer))

    async def delete(self, viewer: Viewer, nav_id: int) -> None:
        """Soft delete of the node and everything below it."""
        node = await self._require(nav_id)
        access = await self.access(node, viewer)
        if not access.can_edit:
            raise ForbiddenAction("Общие карточки нельзя удалять", code="read_only")
        stamp = utcnow()
        for row in await self._subtree(node.id):
            row.is_delete = True
            row.deleted_at = stamp
            row.place_key = nav_place_key(row.parent_id, is_delete=True)
        await self.session.commit()

    async def restore(self, viewer: Viewer, nav_id: int) -> dict[str, Any]:
        """Undo a soft delete: the card and what was deleted together with it.

        A branch deleted in one go shares ``deleted_at``, so restoring the root
        brings the branch back; subtrees deleted separately keep their state.
        """
        node = await self.session.get(NavNode, nav_id)
        if node is None or not node.is_delete:
            raise NotFound("Удалённая карточка не найдена")
        if node.user_id != viewer.user_id and not viewer.is_superadmin:
            raise ForbiddenAction("Восстановить может только владелец", code="not_owner")
        if node.parent_id is not None:
            parent = await self.session.get(NavNode, node.parent_id)
            if parent is None or parent.is_delete:
                raise Conflict(
                    "Родительская карточка тоже удалена — сначала восстановите её",
                    code="parent_deleted",
                )

        stamp = node.deleted_at
        restored = 0
        for row in await self._deleted_branch(node.id):
            # only what went down together with this card
            if stamp is not None and row.deleted_at is not None and row.deleted_at != stamp:
                continue
            row.is_delete = False
            row.deleted_at = None
            row.refresh_place()
            restored += 1
        await self._flush_unique(node)
        logger.info("restored %s cards from nav %s", restored, nav_id)
        return serialise(node, access=await self.access(node, viewer))

    async def trashed(self, viewer: Viewer, limit: int = 50) -> list[dict[str, Any]]:
        """Deleted cards of the viewer's own tree (newest first) — the recycle bin.

        Recycle-bin items carry ``can_edit``/``is_owner`` like live cards so the
        UI can decide whether to offer "restore".
        """
        if not viewer.is_authenticated:
            return []
        stmt = (
            select(NavNode)
            .where(NavNode.user_id == viewer.user_id, NavNode.is_delete.is_(True))
            .order_by(NavNode.deleted_at.desc().nullslast(), NavNode.id.desc())
            .limit(max(1, min(limit, 200)))
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        out: list[dict[str, Any]] = []
        for row in rows:
            parent = await self.session.get(NavNode, row.parent_id) if row.parent_id else None
            access = await self.access(row, viewer)
            item = serialise(row, access=access)
            item["restorable"] = access.can_edit and (parent is None or not parent.is_delete)
            item["parent_name"] = parent.name if parent is not None else None
            out.append(item)
        return out

    # ---- sharing: superadmin only --------------------------------------

    async def set_shared(self, viewer: Viewer, nav_id: int, shared: bool) -> dict[str, Any]:
        """Mark (or unmark) a subtree as the shared space."""
        node = await self._require(nav_id)
        if not viewer.is_superadmin and node.user_id != viewer.user_id:
            raise ForbiddenAction("Объявить общей может только владелец", code="not_owner")
        if node.parent_id is not None and shared:
            raise ValidationFailed(
                "Делайте общей корневую ветку, а не вложенную карточку",
                code="share_root_only",
            )

        node.is_shared = shared
        root_id = node.id if shared else None
        for row in await self._subtree(node.id):
            row.shared_root_id = root_id
        await self.session.commit()
        return serialise(node, access=await self.access(node, viewer))

    # ---- helpers -------------------------------------------------------

    async def _require(self, nav_id: int) -> NavNode:
        node = await self.session.get(NavNode, nav_id)
        if node is None or node.is_delete:
            raise NotFound("Карточка не найдена")
        return node

    async def _deleted_branch(self, root_id: int) -> list[NavNode]:
        """The still-deleted nodes of a branch (the root included)."""
        out: list[NavNode] = []
        frontier = [root_id]
        seen: set[int] = set()
        while frontier:
            rows = list(
                (
                    await self.session.execute(
                        select(NavNode).where(NavNode.id.in_(frontier), NavNode.is_delete.is_(True))
                    )
                )
                .scalars()
                .all()
            )
            frontier = []
            for row in rows:
                if row.id in seen:
                    continue
                seen.add(row.id)
                out.append(row)
                frontier.append(row.id)
            if not frontier:
                break
            frontier = list(
                (await self.session.execute(select(NavNode.id).where(NavNode.parent_id.in_(frontier)))).scalars().all()
            )
        return out

    async def _subtree(self, root_id: int) -> list[NavNode]:
        """The node and all its not-deleted descendants (breadth-first)."""
        out: list[NavNode] = []
        frontier = [root_id]
        seen: set[int] = set()
        while frontier:
            stmt = select(NavNode).where(NavNode.id.in_(frontier), NavNode.is_delete.is_(False))
            rows = list((await self.session.execute(stmt)).scalars().all())
            frontier = []
            for row in rows:
                if row.id in seen:
                    continue
                seen.add(row.id)
                out.append(row)
                frontier.append(row.id)
            if not frontier:
                break
            children = (
                await self.session.execute(
                    select(NavNode.id).where(NavNode.parent_id.in_(frontier), NavNode.is_delete.is_(False))
                )
            ).scalars().all()
            frontier = list(children)
        return out

    async def _move(self, node: NavNode, parent_id: int | None, viewer: Viewer) -> None:
        if parent_id is None:
            node.parent_id = None
        else:
            if parent_id == node.id:
                raise ValidationFailed("Карточка не может быть родителем самой себе", code="cycle")
            parent = await self._require(parent_id)
            if parent.user_id != viewer.user_id:
                raise ForbiddenAction("Нельзя перенести в чужое дерево", code="not_your_tree")
            # no cycles: the new parent must not sit below the node
            cursor: NavNode | None = parent
            while cursor is not None:
                if cursor.id == node.id:
                    raise ValidationFailed("Нельзя перенести карточку в собственного потомка", code="cycle")
                cursor = await self.session.get(NavNode, cursor.parent_id) if cursor.parent_id else None
            node.parent_id = parent_id
        node.refresh_place()

    async def _next_sort(self, user_id: int, parent_id: int | None) -> int:
        stmt = select(NavNode.sort_order).where(
            NavNode.user_id == user_id,
            NavNode.is_delete.is_(False),
            NavNode.parent_id.is_(None) if parent_id is None else NavNode.parent_id == parent_id,
        )
        values = (await self.session.execute(stmt)).scalars().all()
        return (max(values) + 10) if values else 10

    async def _flush_unique(self, node: NavNode) -> None:
        """Commit, turning a sibling name clash into a readable 409."""
        try:
            await self.session.commit()
        except Exception as exc:  # IntegrityError from the unique index
            await self.session.rollback()
            if "place_name" in str(exc) or "UNIQUE" in str(exc).upper():
                raise Conflict("Карточка с таким названием уже есть на этом уровне", code="duplicate_name") from exc
            raise
        await self.session.refresh(node)

