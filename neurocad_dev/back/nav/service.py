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
    CARD_TYPE_CARD,
    CARD_TYPE_FOLDER,
    CARD_TYPES,
    ROLE_ADMIN,
    ROLE_GUEST,
    NavModule,
    NavNode,
    NavRoleAccess,
    nav_place_key,
    utcnow,
)
from neurocad_dev.back.nav.roles import Access, RoleService

__all__ = ["NavService", "Viewer", "SPACE_PERSONAL", "SPACE_SHARED"]

logger = logging.getLogger("neurocad_dev.nav")

SPACE_PERSONAL = "personal"
SPACE_SHARED = "shared"
_CARD_TYPES = CARD_TYPES


class Viewer:
    """Who is looking: a user, or a guest without a session."""

    __slots__ = ("is_authenticated", "role", "user", "user_id", "user_nav_id")

    def __init__(self, user: User | None = None, *, role: str = ROLE_GUEST) -> None:
        self.user = user
        self.user_id = user.id if user is not None else None
        #: экземпляр webapp, которому принадлежит пользователь (0 — корень)
        self.user_nav_id = getattr(user, "nav_id", 0) if user is not None else None
        self.is_authenticated = user is not None
        self.role = (user.role if user is not None else role) or ROLE_GUEST

    @property
    def is_superadmin(self) -> bool:
        return self.role == ROLE_ADMIN

    @property
    def spaces(self) -> tuple[str, ...]:
        """Два пространства: «личное» (своя папка) и «общее» (карточки роли).

        У гостя личного дерева нет — ему доступно только общее.
        """
        if not self.is_authenticated:
            return (SPACE_SHARED,)
        return (SPACE_SHARED, SPACE_PERSONAL)

    def __repr__(self) -> str:  # pragma: no cover - debug helper
        return f"<Viewer user={self.user_id} role={self.role}>"


#: документ модуля по имени — заполняет каталог при синхронизации (см. catalog.py)
_MODULE_DOCS: dict[str, Any] = {}


def register_module_document(name: str, document: Any) -> None:
    """Запомнить документ модуля: из него берутся ``UI_PATH``/``ICON``/``MENU``."""
    _MODULE_DOCS[name] = document


def _module_meta(name: str) -> dict[str, Any]:
    """``UI_PATH``/``ICON``/``MENU`` из документа модуля (если он их объявил)."""
    doc = _MODULE_DOCS.get(name)
    if doc is None:
        return {}
    return {
        "ui_path": getattr(doc, "UI_PATH", None),
        "icon": getattr(doc, "ICON", None),
        "menu": getattr(doc, "MENU_ITEMS", None) or getattr(doc, "MENU", None),
        # модуль-экран, который сам просит пункт в боковом меню (напр. «Генератор»)
        "in_menu": bool(getattr(doc, "MENU_SCREEN", False)),
    }


#: Встроенные модули библиотеки neurocad-dev (лежат не в app/core проекта).
LIBRARY_MODULES: tuple[str, ...] = ("webapp", "blog", "catalog", "htmltemplate")


def library_module_names() -> set[str]:
    """Имена модулей, поставляемых библиотекой neurocad-dev."""
    return set(LIBRARY_MODULES)


def module_settings_definitions(name: str) -> list[dict[str, Any]]:
    """Объявления настроек модуля (``SETTINGS`` в module.py) или пустой список."""
    doc = _MODULE_DOCS.get(name)
    if doc is None:
        return []
    raw = getattr(doc, "SETTINGS", None)
    return list(raw) if raw else []


def has_module_settings(name: str) -> bool:
    """Объявил ли модуль блок настроек (для шестерёнки в сайдбаре)."""
    return bool(module_settings_definitions(name))


def _clean_slug(value: Any) -> str | None:
    """Нормализовать slug карточки-статьи: пустое → None, иначе «YYYYMMDD/HHMMSS»-подобное."""
    if value is None:
        return None
    text = str(value).strip().strip("/")
    if not text:
        return None
    # только безопасные символы пути статьи: латиница/цифры/дефис/подчёркивание/слэш
    cleaned = "".join(ch for ch in text if ch.isalnum() or ch in "-_/")
    return cleaned[:64] or None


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
        "slug": getattr(node, "slug", None),
        "domain": node.domain,
        "domain_status": node.domain_status,
        "domain_checked_at": node.domain_checked_at.isoformat() if node.domain_checked_at else None,
        "is_system": bool(getattr(node, "is_system", False)),
        "system_key": getattr(node, "system_key", None),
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


#: модуль «webapp» — экземпляр-приложение; его навигатор непрозрачен для
#: родителя (внутрь не заходим — у него своя экосистема).
WEBAPP_MODULE = "webapp"

#: Корневой экземпляр webapp платформы (карточки нет — это корень дерева).
ROOT_NAV_ID = 0


def is_webapp(node: Any) -> bool:
    """Карточка-экземпляр модуля webapp?"""
    return getattr(node, "module", None) == WEBAPP_MODULE


def is_webapp_instance_id(nav_id: int | None) -> bool:
    """Экземпляр — корневой webapp (0) или карточка-экземпляр webapp?"""
    return nav_id is not None and int(nav_id) >= 0


class NavService:
    """Reads and mutates the tree, enforcing ownership and sharing rules."""

    def __init__(self, session: AsyncSession, *, app_provider: bool = False) -> None:
        self.session = session
        #: создание экземпляров webapp (дочерних приложений) разрешено? По
        #: умолчанию нет — MIT-каркас обслуживает одно корневое приложение.
        self.app_provider = bool(app_provider)
        self.roles = RoleService(session)

    # ---- reading ------------------------------------------------------

    async def visible_modules(self, viewer: Viewer) -> set[str]:
        """Module names this viewer may read (superadmin: everything)."""
        if viewer.is_superadmin:
            rows = (await self.session.execute(select(NavModule.name))).scalars().all()
            return set(rows)
        rights = await self.roles.rights(viewer.role)
        return {module for module, (can_read, _) in rights.items() if can_read}

    async def tree(self, viewer: Viewer, space: str = SPACE_SHARED) -> list[dict[str, Any]]:
        """Дерево навигатора для зрителя — с разделением «личное» / «общее».

        * ``space="personal"`` — личное пространство: своя папка пользователя
          (``system_key = user:<id>``); гость его не видит;
        * ``space="shared"`` — общее пространство: карточки, открытые роли
          (``nc_nav_roles``); у суперадмина — всё дерево, кроме папки
          «Пользователи» (она доступна только ему в личном пространстве).
        """
        if space == SPACE_PERSONAL:
            if not viewer.is_authenticated:
                return []
            rows = await self._own_rows(viewer)
        else:
            rows = await self._shared_rows(viewer)
            if viewer.is_authenticated:
                seen = {row.id for row in rows}
                for extra in await self._role_granted_rows(viewer):
                    if extra.id not in seen and not self._is_system_row(extra):
                        seen.add(extra.id)
                        rows.append(extra)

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

    def _is_system_row(self, node: NavNode) -> bool:
        """Служебные узлы («Пользователи» и папки пользователей) — не для общего."""
        key = getattr(node, "system_key", None) or ""
        return key == self.USERS_KEY or key.startswith(self.USER_KEY)

    async def _role_granted_rows(self, viewer: Viewer) -> list[NavNode]:
        """Карточки, открытые роли зрителя (``nc_nav_roles``) — корнем.

        Показываем сам узел-получатель приглашения (если его родитель не
        открыт той же роли — иначе он придёт как потомок родителя).
        """
        if not viewer.role:
            return []
        grants = (
            await self.session.execute(
                select(NavRoleAccess).where(
                    NavRoleAccess.role_code == viewer.role, NavRoleAccess.can_read.is_(True)
                )
            )
        ).scalars().all()
        if not grants:
            return []
        node_ids = [grant.node_id for grant in grants]
        nodes = (
            await self.session.execute(
                select(NavNode).where(NavNode.id.in_(node_ids), NavNode.is_delete.is_(False))
            )
        ).scalars().all()
        by_id = {node.id: node for node in nodes}
        granted_ids = set(node_ids)
        roots: list[NavNode] = []
        for node in nodes:
            # если родитель тоже открыт роли — узел придёт через него
            if node.parent_id in granted_ids and node.parent_id in by_id:
                continue
            roots.append(node)
        return roots

    async def children(self, row: NavNode, viewer: Viewer) -> list[dict[str, Any]]:
        """Readable, not-deleted children of a card (one level).

        Навигаторэкземпляра webapp непрозрачен для родителя: в его дети-
        карточки не заходим — открыть webapp можно только войдя в него.
        """
        if is_webapp(row) and not self._inside_webapp(row, viewer):
            return []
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
            # дети папки — одним уровнем вглубь (чтобы «Внутри: N» показывалось
            # у папок, который пришли не корнем дерева)
            kids: list[dict[str, Any]] | None = None
            if kid.card_type == CARD_TYPE_FOLDER:
                kids = await self._child_cards(kid, modules, viewer)
            out.append(serialise(kid, access=access, children=kids))
        return out

    async def _child_cards(
        self, row: NavNode, modules: set[str], viewer: Viewer
    ) -> list[dict[str, Any]]:
        """Прямые читаемые дети папки (без углубления) — для счётчика «Внутри:N»."""
        stmt = (
            select(NavNode)
            .where(NavNode.parent_id == row.id, NavNode.is_delete.is_(False))
            .order_by(NavNode.sort_order, NavNode.name)
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        out: list[dict[str, Any]] = []
        for kid in rows:
            if not self._module_readable(kid, modules, viewer):
                continue
            access = await self.access(kid, viewer)
            if not access.can_read:
                continue
            out.append(serialise(kid, access=access))
        return out

    async def children_of(self, row: NavNode, viewer: Viewer) -> list[dict[str, Any]]:
        """Как ``children``, но плюс дети, открытые роли зрителя (для корней-папок)."""
        return await self.children(row, viewer)

    async def available_modules(self, viewer: Viewer) -> list[dict[str, Any]]:
        """Modules this viewer may use (``[{name, title, ui_path, icon}]``).

        ``ui_path``/``icon`` come from the module document (``UI_PATH``/``ICON``)
        when the module declares them — that is how a module says "my screen
        lives at /<name>, not at /module/<name>".
        """
        if not viewer.is_authenticated:
            return []
        return await self._module_items(viewer, all_modules=False)

    async def _module_items(self, viewer: Viewer, *, all_modules: bool = False) -> list[dict[str, Any]]:
        stmt = select(NavModule).where(NavModule.is_present.is_(True)).order_by(NavModule.name)
        rows = (await self.session.execute(stmt)).scalars().all()
        visible = set() if all_modules else await self.visible_modules(viewer)
        out: list[dict[str, Any]] = []
        for row in rows:
            if not (all_modules or viewer.is_superadmin or row.name in visible):
                continue
            if row.name == WEBAPP_MODULE and not self.app_provider:
                # модуль webapp не предлагается для карточек (каркас — одно приложение)
                continue
            item: dict[str, Any] = {"name": row.name, "title": row.title or row.name}
            meta = _module_meta(row.name)
            if meta.get("ui_path"):
                item["ui_path"] = meta["ui_path"]
            if meta.get("icon"):
                item["icon"] = meta["icon"]
            if meta.get("in_menu"):
                item["in_menu"] = True
            # настройки модуля (SETTINGS) ИЛИ настройки экземпляра
            # (у «Каталога страниц» их нет на модуль — они в config карточки:
            # sidebar_menu, random_start)
            if module_settings_definitions(row.name) or row.name in ("catalog",):
                item["has_settings"] = True
            menu = meta.get("menu")
            if isinstance(menu, list) and menu:
                item["menu"] = menu
            elif menu is False:
                item["menu"] = False
            out.append(item)
        return out

    async def folders(self, viewer: Viewer, exclude: int | None = None) -> list[dict[str, Any]]:
        """Папки, куда можно переместить карточку (плоско, с ``depth``).

        Суперадмин видит все папки дерева (в т.ч. личные папки пользователей);
        пользователь — свою личную папку и её подпапки. ``exclude`` исключает
        перемещаемый узел вместе со всем, что под ним (иначе вышел бы цикл).
        """
        if not viewer.is_authenticated:
            return []
        rows = list(
            (
                await self.session.execute(
                    select(NavNode).where(
                        NavNode.is_delete.is_(False),
                        # "link" is the legacy folder name, rewritten by the 0004
                        # migration; until a database runs it, both must count
                        NavNode.card_type.in_((CARD_TYPE_FOLDER, "link")),
                    )
                )
            )
            .scalars()
            .all()
        )
        own_folder: NavNode | None = None
        if not viewer.is_superadmin:
            own_folder = (
                await self.session.execute(
                    select(NavNode).where(
                        NavNode.system_key == f"{self.USER_KEY}{viewer.user_id}",
                        NavNode.is_delete.is_(False),
                    )
                )
            ).scalar_one_or_none()
            if own_folder is not None:
                # личная папка пользователя — корень его видимого дерева
                allowed = {own_folder.id}
                frontier = [own_folder.id]
                by_parent: dict[int | None, list[NavNode]] = {}
                for row in rows:
                    by_parent.setdefault(row.parent_id, []).append(row)
                while frontier:
                    nxt: list[int] = []
                    for pid in frontier:
                        for row in by_parent.get(pid, []):
                            if row.id not in allowed:
                                allowed.add(row.id)
                                nxt.append(row.id)
                    frontier = nxt
                rows = [row for row in rows if row.id in allowed]
            else:
                rows = [row for row in rows if row.user_id == viewer.user_id]
        by_id = {row.id: row for row in rows}
        blocked: set[int] = set()
        if exclude is not None:
            blocked = {exclude} | {id_ for id_ in by_id if self._is_below(by_id, id_, exclude)}
        out: list[dict[str, Any]] = []

        def walk(parent_id: int | None, depth: int, seen: set[int]) -> None:
            kids = [row for row in rows if row.parent_id == parent_id]
            kids.sort(key=lambda r: (r.sort_order, r.name.lower(), r.id))
            for kid in kids:
                if kid.id in blocked or kid.id in seen:
                    continue
                out.append({"id": kid.id, "name": kid.name, "depth": depth})
                walk(kid.id, depth + 1, seen | {kid.id})

        if own_folder is not None:
            # своя личная папка — тоже вариант («переместить в корень»),
            # затем её подпапки
            if own_folder.id not in blocked:
                out.append({"id": own_folder.id, "name": own_folder.name, "depth": 0})
                walk(own_folder.id, 1, {own_folder.id})
        else:
            walk(None, 0, set())
        return out

    @staticmethod
    def _is_below(by_id: dict[int, NavNode], node_id: int, ancestor_id: int) -> bool:
        """Is ``node_id`` inside the subtree of ``ancestor_id``?"""
        cursor: NavNode | None = by_id.get(node_id)
        seen: set[int] = set()
        while cursor is not None and cursor.id not in seen:
            seen.add(cursor.id)
            if cursor.parent_id == ancestor_id:
                return True
            cursor = by_id.get(cursor.parent_id) if cursor.parent_id else None
        return False


    async def node(self, nav_id: int, viewer: Viewer) -> dict[str, Any]:
        """One card with its children — the entry point when a card is clicked.

        Для карточки webapp дети не отдаются (непрозрачна для родителя):
        видно имя/иконку/домен, а внутрь — только вход в этот webapp.
        """
        row = await self._require(nav_id)
        access = await self.access(row, viewer)
        if not access.can_read:
            raise NotFound("Карточка не найдена")
        if is_webapp(row) and not self._inside_webapp(row, viewer):
            data = serialise(row, access=access, children=[])
            data["opaque"] = True
            return data
        kids = (
            await self.session.execute(
                select(NavNode)
                .where(NavNode.parent_id == row.id, NavNode.is_delete.is_(False))
                .order_by(NavNode.sort_order, NavNode.name)
            )
        ).scalars().all()
        modules = await self.visible_modules(viewer)
        children: list[dict[str, Any]] = []
        for kid in kids:
            if not self._module_readable(kid, modules, viewer):
                continue
            kaccess = await self.access(kid, viewer)
            if not kaccess.can_read:
                continue
            # дети папки-ребёнка (один уровень) — для «Внутри: N» на экране папки
            grand: list[dict[str, Any]] | None = None
            if kid.card_type == CARD_TYPE_FOLDER:
                grand = await self._child_cards(kid, modules, viewer)
            children.append(serialise(kid, access=kaccess, children=grand))
        data = serialise(row, access=access, children=children)
        data["path"] = await self.path(row)
        return data

    async def path(self, row: NavNode) -> list[dict[str, Any]]:
        """Folders from the root down to this node — breadcrumbs for the UI.

        ``[{"id", "name"}, …]``, oldest first, the node itself last. A deleted
        or missing ancestor simply ends the walk.
        """
        chain: list[dict[str, Any]] = [{"id": row.id, "name": row.name}]
        seen: set[int] = {row.id}
        cursor = await self.session.get(NavNode, row.parent_id) if row.parent_id else None
        while cursor is not None and cursor.id not in seen:
            seen.add(cursor.id)
            chain.append({"id": cursor.id, "name": cursor.name})
            cursor = await self.session.get(NavNode, cursor.parent_id) if cursor.parent_id else None
        chain.reverse()
        return chain

    async def _public_site_root(self, row: NavNode) -> bool:
        """Узел лежит в ветке с подтверждённым доменом (ветка = сайт, п.13)."""
        cursor: NavNode | None = row
        seen: set[int] = set()
        while cursor is not None and cursor.id not in seen:
            seen.add(cursor.id)
            if cursor.domain and cursor.domain_status == "verified":
                return True
            if cursor.parent_id is None:
                break
            cursor = await self.session.get(NavNode, cursor.parent_id)
        return False

    async def _role_on_card(self, row: NavNode, role: str) -> tuple[bool, bool] | None:
        """Права роли на карточку (и её предков): ``(can_read, can_write)`` или None.

        «Любой карточке можно разрешить роль»: строка ``nc_nav_roles`` на
        узле открывает его роли, а права наследуются вниз по ветке — берём
        ближайшего предка (сам узел, потом родитель…) с выдачей роли.
        """
        cursor: NavNode | None = row
        seen: set[int] = set()
        while cursor is not None and cursor.id not in seen:
            seen.add(cursor.id)
            grant = (
                await self.session.execute(
                    select(NavRoleAccess).where(
                        NavRoleAccess.node_id == cursor.id, NavRoleAccess.role_code == role
                    )
                )
            ).scalar_one_or_none()
            if grant is not None:
                return bool(grant.can_read), bool(grant.can_write)
            if cursor.parent_id is None:
                break
            cursor = await self.session.get(NavNode, cursor.parent_id)
        return None

    async def _visible_by_role(self, row: NavNode, viewer: Viewer) -> tuple[bool, bool] | None:
        """Ближайшая выдача роли на карточку для роли зрителя (None — нет)."""
        if not viewer.role:
            return None
        return await self._role_on_card(row, viewer.role)

    async def _webapp_of(self, row: NavNode) -> NavNode | None:
        """Экземпляр webapp, чей навигатор — ведомство этого узла.

        Если узел сам webapp-карточка — он сам; если папка/карточка внутри
        webapp-ветки — ближайший webapp-предок; у корня (верхний уровень
        дерева) webapp не найден — это корневой webapp (ROOT_NAV_ID=0).
        """
        cursor: NavNode | None = row
        seen: set[int] = set()
        while cursor is not None and cursor.id not in seen:
            seen.add(cursor.id)
            if is_webapp(cursor):
                return cursor
            if cursor.parent_id is None:
                break
            cursor = await self.session.get(NavNode, cursor.parent_id)
        return None

    def _inside_webapp(self, webapp: NavNode, viewer: Viewer) -> bool:
        """Зритель — «свой» для этого webapp: его пользователь (``User.nav_id``).

        Суперадмин корня (nav_id=0) НЕ «свой» для чужого (дочернего) webapp:
        в экосистему дочернего webapp можно попасть только её пользователем.
        """
        return viewer.user_nav_id is not None and int(viewer.user_nav_id) == int(webapp.id)

    async def _webapp_allows(self, row: NavNode, viewer: Viewer) -> bool:
        """Можно ли зрителю работать с узлом внутри дочернего webapp.

        Навигатор дочернего webapp непрозрачен для родителя: данные и
        карточки экземпляра видны только пользователям этого webapp
        (``User.nav_id == webapp.id``). Суперадмин корня сюда не допущен.
        Корневой webapp (ROOT_NAV_ID=0) — обычное дерево, без ограничений.
        """
        webapp = await self._webapp_of(row)
        if webapp is None:
            return True  # корневой webapp (0)
        if viewer.user_nav_id is not None and int(viewer.user_nav_id) == webapp.id:
            return True
        # карточка-экземпляр webapp сама по себе видна тому, у кого есть доступ
        # к ней (её открытие = вход в экземпляр), но её внутренности — нет.
        if is_webapp(row) and row.id == webapp.id:
            return True
        return False

    async def _roles_for(self, row: NavNode) -> RoleService:
        """Роли экземпляра webapp, к которому относится узел (0 — корень)."""
        webapp = await self._webapp_of(row)
        return RoleService(self.session, webapp.id if webapp is not None else ROOT_NAV_ID)

    async def access(self, row: NavNode, viewer: Viewer) -> Access:
        """Read/edit rights on one node.

        * суперадмин — всё;
        * владелец — читает и редактирует своё;
        * общая ветка — читается, если роль может читать модуль;
        * карточка, открытая по роли (``nc_nav_roles``, наследуется вниз) —
          читается этой ролью; запись — если выданы ``can_write``;
        * ветка с подтверждённым доменом (п.13, «ветка = сайт») — читается
          всем (сайт публичный), даже гостем; запись — только по обычным
          правилам (владелец);
        * иначе — нет доступа.
        """
        if not await self._webapp_allows(row, viewer):
            return Access(can_read=False, can_write=False, is_owner=False, is_superadmin=False)

        roles = await self._roles_for(row)
        if await self._public_site_root(row):
            is_owner = viewer.user_id is not None and row.user_id == viewer.user_id
            writable = is_owner and await roles.can_access(viewer.role, row.module, write=True)
            return Access(can_read=True, can_write=bool(writable), is_owner=is_owner,
                          is_superadmin=viewer.is_superadmin)

        if viewer.is_superadmin:
            return Access(can_read=True, can_write=True, is_owner=True, is_superadmin=True)

        is_owner = viewer.user_id is not None and row.user_id == viewer.user_id
        granted = await self._visible_by_role(row, viewer)

        if is_owner:
            # владелец (личной папки) — полные права на свои карточки
            return Access(can_read=True, can_write=True, is_owner=True, is_superadmin=False)
        if granted is not None and granted[0]:
            # роль на карточке: модуль ещё должен быть ей доступен (права роли
            # на модуль), иначе карточку не открыть — но сам узел виден
            module_ok = await roles.can_access(viewer.role, row.module) if row.module else True
            return Access(can_read=module_ok, can_write=bool(granted[1]) and module_ok,
                          is_owner=False, is_superadmin=False)
        return Access(can_read=False, can_write=False, is_owner=False, is_superadmin=False)

    async def _own_rows(self, viewer: Viewer) -> list[NavNode]:
        """Корни «личного пространства» зрителя.

        Дерево одно на проект: корень — у суперадмина (его ``parent_id = NULL``),
        в его корне лежит папка «Пользователи», внутри неё — папка пользователя
        (``system_key = user:<id>``) — это и есть личное пространство. Поэтому:

        * суперадмин видит корни всего дерева (``parent_id = NULL``);
        * обычный пользователь видит **содержимое** своей папки (её дети),
          а не саму папку карточкой;
        * если папки пользователя ещё нет (старые данные) — его собственные
          корни, как раньше.
        """
        if viewer.is_superadmin:
            stmt = select(NavNode).where(
                NavNode.is_delete.is_(False),
                NavNode.shared_root_id.is_(None),
                NavNode.parent_id.is_(None),
            )
            return list((await self.session.execute(stmt)).scalars().all())

        folder = (
            await self.session.execute(
                select(NavNode).where(
                    NavNode.system_key == f"{self.USER_KEY}{viewer.user_id}",
                    NavNode.is_delete.is_(False),
                )
            )
        ).scalar_one_or_none()
        if folder is not None:
            # Личное пространство = содержимое папки пользователя
            stmt = (
                select(NavNode)
                .where(
                    NavNode.parent_id == folder.id,
                    NavNode.is_delete.is_(False),
                    NavNode.shared_root_id.is_(None),
                )
                .order_by(NavNode.sort_order, NavNode.name)
            )
            return list((await self.session.execute(stmt)).scalars().all())

        stmt = select(NavNode).where(
            NavNode.user_id == viewer.user_id,
            NavNode.is_delete.is_(False),
            NavNode.shared_root_id.is_(None),
            NavNode.parent_id.is_(None),
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def _shared_rows(self, viewer: Viewer) -> list[NavNode]:
        """Корни «общего пространства»: всё дерево суперадмина, кроме «Пользователи».

        Личные папки пользователей (``system_key = user:<id>``) и сама папка
        «Пользователи» в общее не попадают — они видны только суперадмину
        (в его личном пространстве).
        """
        stmt = select(NavNode).where(
            NavNode.is_delete.is_(False),
            NavNode.parent_id.is_(None),
            NavNode.shared_root_id.is_(None),
        )
        # корни общего пространства — дерево суперадмина
        superadmins = select(User.id).where(User.role == ROLE_ADMIN)
        stmt = stmt.where(NavNode.user_id.in_(superadmins))
        rows = list((await self.session.execute(stmt)).scalars().all())
        return [row for row in rows if not self._is_system_row(row)]

    async def creatable_modules(self, viewer: Viewer) -> list[dict[str, Any]]:
        """Модули для диалога «Добавить» в навигаторе.

        Пользователь создаёт карточки в своей личной папке (полные права у
        владельца), поэтому список — все установленные модули (кроме webapp);
        гостю создавать нечего. Формат тот же, что у ``available_modules``.
        """
        if not viewer.is_authenticated:
            return []
        return await self._module_items(viewer, all_modules=True)

    def _module_readable(self, row: NavNode, modules: set[str], viewer: Viewer) -> bool:
        if viewer.is_superadmin:
            return True
        if viewer.user_id is not None and row.user_id == viewer.user_id:
            return True  # свои карточки (личная папка) видны независимо от прав роли
        if not row.module:
            return True  # a plain link card
        if is_webapp(row):
            return True  # экземпляр webapp виден (непрозрачен, но видим)
        return row.module in modules

    # ---- writing: only the owner ---------------------------------------

    async def create(
        self,
        viewer: Viewer,
        *,
        name: str,
        module: str | None = None,
        parent_id: int | None = None,
        card_type: str = CARD_TYPE_CARD,
        description: str | None = None,
        icon: str | None = None,
        config: dict[str, Any] | None = None,
        sort_order: int | None = None,
        slug: str | None = None,
    ) -> dict[str, Any]:
        if not viewer.is_authenticated:
            raise ForbiddenAction("Гостю нельзя создавать карточки", code="guest_read_only")

        name = (name or "").strip()[:128]
        if not name:
            raise ValidationFailed("Укажите название карточки", code="name_required")
        if card_type not in _CARD_TYPES:
            raise ValidationFailed(
                "Тип карточки: «карточка» или «папка»", code="invalid_card_type"
            )
        # a folder groups cards, it does not open a module; a card always opens one
        if card_type == CARD_TYPE_FOLDER:
            module = None
        elif not module:
            raise ValidationFailed("Для карточки выберите модуль", code="module_required")

        parent: NavNode | None = None
        if parent_id is not None:
            parent = await self._require_parent(parent_id, viewer)
        elif not viewer.is_superadmin:
            # вне своей личной папки создавать можно только суперадмину
            raise ForbiddenAction(
                "Создавать карточки вне своей личной папки может только суперадмин",
                code="not_your_tree",
            )

        owner_id = await self._owner_id_for(parent, viewer)

        if module is not None:
            if module == WEBAPP_MODULE and not self.app_provider:
                # как будто модуля нет: каркас — одно приложение
                raise ValidationFailed("Модуль не установлен", code="module_missing")
            # в своей папке пользователь создаёт карточку любого модуля (полные
            # права у владельца); вне её — суперадмин, ему права роли не нужны
            if owner_id != viewer.user_id or viewer.is_superadmin:
                if not await self.roles.can_access(viewer.role, module):
                    raise ForbiddenAction("Нет доступа к этому модулю", code="module_forbidden")
            entry = (await self.session.execute(select(NavModule).where(NavModule.name == module))).scalar_one_or_none()
            if entry is None or not entry.is_present:
                raise ValidationFailed("Модуль не установлен", code="module_missing")

        if sort_order is None:
            sort_order = await self._next_sort(owner_id, parent.id if parent else None)

        node = NavNode(
            user_id=owner_id,
            parent_id=parent.id if parent else None,
            module=module,
            card_type=card_type,
            name=name,
            description=(description or None),
            icon=(icon or None),
            config=json.dumps(config, ensure_ascii=False) if config is not None else None,
            sort_order=int(sort_order),
            slug=_clean_slug(slug),
        )
        node.place_key = nav_place_key(node.parent_id)
        self.session.add(node)
        await self._flush_unique(node)
        if is_webapp(node):
            # новый экземпляр webapp — свои системные роли (admin/user/guest)
            await RoleService(self.session, node.id).ensure_system_roles()
        return serialise(node, access=await self.access(node, viewer))

    async def update(self, viewer: Viewer, nav_id: int, **fields: Any) -> dict[str, Any]:
        node = await self._require(nav_id)
        if node.is_system:
            allowed = {"sort_order"}
            touching = {k for k, v in fields.items() if v is not None}
            if touching - allowed:
                raise ForbiddenAction(
                    "Системную папку нельзя переименовать, перенести или удалить", code="system_node"
                )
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
        if fields.get("card_type") is not None:
            await self._retype(node, str(fields["card_type"]))
        if "parent_id" in fields:
            await self._move(node, fields["parent_id"], viewer)
        if "slug" in fields:
            node.slug = _clean_slug(fields.get("slug"))

        await self._flush_unique(node)
        return serialise(node, access=await self.access(node, viewer))

    async def reorder(self, viewer: Viewer, nav_id: int, direction: str) -> dict[str, Any]:
        """Переставить карточку (папку) на уровень выше/ниже среди соседей.

        Меняется местами с соседней карточкой того же уровня (тот же
        ``parent_id``). Порядок хранится в ``sort_order``; после перестановки
        соседям проставляются свежие номера 10, 20, 30… (одинаковый порядок,
        как в ``children``/``tree``: sort_order, имя, id).
        """
        if direction not in ("up", "down"):
            raise ValidationFailed("Направление: up или down", code="invalid_direction")
        node = await self._require(nav_id)
        access = await self.access(node, viewer)
        if not access.can_edit:
            raise ForbiddenAction("Нет прав на изменение порядка", code="read_only")

        stmt = select(NavNode).where(
            NavNode.is_delete.is_(False),
            NavNode.parent_id.is_(None) if node.parent_id is None else NavNode.parent_id == node.parent_id,
        )
        siblings = list((await self.session.execute(stmt)).scalars().all())
        siblings.sort(key=lambda r: (r.sort_order, r.name.lower(), r.id))
        idx = next((i for i, r in enumerate(siblings) if r.id == node.id), None)
        if idx is None:
            raise NotFound("Карточка не найдена")
        swap = idx - 1 if direction == "up" else idx + 1
        if swap < 0 or swap >= len(siblings):
            # уже крайняя — ничего не меняем
            return serialise(node, access=access)
        siblings[idx], siblings[swap] = siblings[swap], siblings[idx]
        for i, row in enumerate(siblings):
            row.sort_order = (i + 1) * 10
        await self.session.commit()
        await self.session.refresh(node)
        return serialise(node, access=await self.access(node, viewer))

    async def delete(self, viewer: Viewer, nav_id: int) -> None:
        """Soft delete of the node and everything below it."""
        node = await self._require(nav_id)
        if node.is_system:
            raise ForbiddenAction("Системную папку удалить нельзя", code="system_node")
        if is_webapp(node):
            raise ForbiddenAction("Экземпляр webapp удалить нельзя", code="webapp_node")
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

    # ---- системные узлы: «Пользователи» и папка пользователя -----------

    #: ключ предопределённой папки «Пользователи» (в корне дерева суперадмина)
    USERS_KEY = "users"
    #: префикс ключа личной папки пользователя (``user:<id>``)
    USER_KEY = "user:"

    async def _system_node(self, key: str) -> NavNode | None:
        return (
            await self.session.execute(
                select(NavNode).where(NavNode.system_key == key, NavNode.is_delete.is_(False))
            )
        ).scalar_one_or_none()

    async def ensure_system_tree(self) -> NavNode | None:
        """Создать предопределённое дерево: папку «Пользователи» в корне суперадмина.

        Одно дерево на проект: корень — у суперадмина (``parent_id = NULL``),
        в корне лежит неудаляемая папка «Пользователи» (``system_key = users``),
        внутри неё при регистрации появляется папка пользователя.
        """
        admin = (
            await self.session.execute(select(User).where(User.role == ROLE_ADMIN).order_by(User.id))
        ).scalars().first()
        if admin is None:
            return None
        folder = await self._system_node(self.USERS_KEY)
        if folder is not None:
            return folder
        folder = NavNode(
            user_id=admin.id,
            parent_id=None,
            module=None,
            card_type=CARD_TYPE_FOLDER,
            name="Пользователи",
            icon="users",
            sort_order=-1000,
            is_system=True,
            system_key=self.USERS_KEY,
        )
        folder.place_key = nav_place_key(None)
        self.session.add(folder)
        try:
            await self.session.commit()
        except Exception:
            await self.session.rollback()
            return await self._system_node(self.USERS_KEY)
        await self.session.refresh(folder)
        return folder

    async def ensure_user_folder(self, user: User) -> NavNode:
        """Личная папка пользователя внутри «Пользователи» — корень его дерева.

        Имя уникальное среди пользователей: ``username`` (если занято — с
        суффиксом). Папка помечена ``is_system``: её нельзя удалить/перенести.
        """
        key = f"{self.USER_KEY}{user.id}"
        folder = await self._system_node(key)
        if folder is not None:
            # id мог остаться от удалённого пользователя (SQLite переиспользует
            # id): папка старая, а имя должно быть текущего username
            want = (user.username or f"user{user.id}")[:128]
            if not folder.is_delete and want and folder.name != want:
                folder.name = await self._unique_child_name(folder.parent_id, want)
                await self.session.commit()
                await self.session.refresh(folder)
            return folder
        users = await self.ensure_system_tree()
        parent_id = users.id if users is not None else None
        name = await self._unique_child_name(parent_id, (user.username or f"user{user.id}")[:128])
        folder = NavNode(
            user_id=user.id,
            parent_id=parent_id,
            module=None,
            card_type=CARD_TYPE_FOLDER,
            name=name,
            icon="user",
            sort_order=user.id,
            is_system=True,
            system_key=key,
        )
        folder.place_key = nav_place_key(parent_id)
        self.session.add(folder)
        try:
            await self.session.commit()
        except Exception:
            await self.session.rollback()
            existing = await self._system_node(key)
            if existing is not None:
                return existing
            raise
        await self.session.refresh(folder)
        return folder

    async def _unique_child_name(self, parent_id: int | None, base: str) -> str:
        """Имя папки, свободное среди детей ``parent_id`` (уникальность в дереве)."""
        stmt = select(NavNode.name).where(
            NavNode.is_delete.is_(False),
            NavNode.parent_id.is_(None) if parent_id is None else NavNode.parent_id == parent_id,
        )
        taken = set((await self.session.execute(stmt)).scalars().all())
        if base not in taken:
            return base
        for n in range(2, 1000):
            candidate = f"{base[:120]}_{n}"
            if candidate not in taken:
                return candidate
        return f"{base[:110]}_{int(__import__('time').time())}"

    # ---- права роли на карточку -----------------------------------------

    async def card_roles(self, nav_id: int, viewer: Viewer) -> list[dict[str, Any]]:
        """Список ролей, которым открыта карточка (владелец или суперадмин)."""
        node = await self._require(nav_id)
        access = await self.access(node, viewer)
        if not (access.can_edit or viewer.is_superadmin):
            raise ForbiddenAction("Нет прав видеть роли этой карточки", code="read_only")
        rows = (
            await self.session.execute(select(NavRoleAccess).where(NavRoleAccess.node_id == nav_id))
        ).scalars().all()
        return [
            {"role": row.role_code, "can_read": row.can_read, "can_write": row.can_write}
            for row in rows
        ]

    async def set_card_role(
        self, viewer: Viewer, nav_id: int, role_code: str, *, can_read: bool = True, can_write: bool = False
    ) -> dict[str, Any]:
        """Разрешить роль на карточке (или обновить её права)."""
        node = await self._require(nav_id)
        access = await self.access(node, viewer)
        if not (access.can_edit or viewer.is_superadmin):
            raise ForbiddenAction("Открывать карточку ролям может владелец", code="read_only")
        code = (role_code or "").strip().lower()
        if not code:
            raise ValidationFailed("Укажите роль", code="role_required")
        if code == ROLE_ADMIN:
            raise ValidationFailed("Администратору доступ и так открыт", code="role_admin")
        role = await self.roles.role(code)
        if role is None and code not in ("user", "guest"):
            raise ValidationFailed("Неизвестная роль", code="invalid_role")
        if not can_read:
            can_write = False
        grant = (
            await self.session.execute(
                select(NavRoleAccess).where(NavRoleAccess.node_id == nav_id, NavRoleAccess.role_code == code)
            )
        ).scalar_one_or_none()
        if grant is None:
            grant = NavRoleAccess(node_id=nav_id, role_code=code)
            self.session.add(grant)
        grant.can_read = bool(can_read)
        grant.can_write = bool(can_write) and bool(can_read)
        await self.session.commit()
        return {"role": code, "can_read": grant.can_read, "can_write": grant.can_write}

    async def remove_card_role(self, viewer: Viewer, nav_id: int, role_code: str) -> None:
        node = await self._require(nav_id)
        access = await self.access(node, viewer)
        if not (access.can_edit or viewer.is_superadmin):
            raise ForbiddenAction("Закрывать карточку от ролей может владелец", code="read_only")
        grant = (
            await self.session.execute(
                select(NavRoleAccess).where(
                    NavRoleAccess.node_id == nav_id, NavRoleAccess.role_code == (role_code or "").strip().lower()
                )
            )
        ).scalar_one_or_none()
        if grant is not None:
            await self.session.delete(grant)
            await self.session.commit()

    async def _owner_id_for(self, parent: NavNode | None, viewer: Viewer) -> int:
        """Владелец новой карточки.

        Если создают внутри личной папки пользователя (или её подпапки) —
        владелец этот пользователь: полные права на карточку по умолчанию у
        него и у суперадмина. Вне личных папок — тот, кто создаёт.
        """
        if parent is None:
            return viewer.user_id
        cursor: NavNode | None = parent
        seen: set[int] = set()
        while cursor is not None and cursor.id not in seen:
            seen.add(cursor.id)
            key = getattr(cursor, "system_key", None) or ""
            if key.startswith(self.USER_KEY):
                return cursor.user_id
            cursor = (
                await self.session.get(NavNode, cursor.parent_id) if cursor.parent_id else None
            )
        return viewer.user_id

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

    async def _require_parent(self, parent_id: int, viewer: Viewer) -> NavNode:
        """The node a child is put into: it must be a folder in the viewer's tree.

        A *card* opens a module page; it has no inside to step into, so it
        cannot hold children — that is what folders are for.
        """
        parent = await self._require(parent_id)
        # Карточка webapp — «корень сайта» для своих пользователей (экземпляр):
        # они (и суперадмин) могут создавать внутри неё карточки-разделы.
        if is_webapp(parent) and self._inside_webapp(parent, viewer):
            return parent
        # Суперадмин может создавать карточки и папки в любом месте дерева (в т.ч.
        # в личных папках пользователей); остальные — только в своём дереве.
        if not viewer.is_superadmin and parent.user_id != viewer.user_id:
            raise ForbiddenAction("Нельзя добавить карточку в чужое дерево", code="not_your_tree")
        if parent.card_type not in (CARD_TYPE_FOLDER, "link"):
            raise ValidationFailed(
                "Внутрь можно войти только в папку: у карточки нет содержимого",
                code="not_a_folder",
            )
        return parent

    async def _retype(self, node: NavNode, card_type: str) -> None:
        """Switch folder ⇄ card, keeping the tree consistent.

        A card cannot turn into a folder while it has a module page (that is
        what makes it a card) and a folder cannot turn into a card while it
        still holds children — empty it first.
        """
        if card_type not in _CARD_TYPES:
            raise ValidationFailed("Тип карточки: «карточка» или «папка»", code="invalid_card_type")
        if card_type == node.card_type:
            return
        if card_type == CARD_TYPE_FOLDER:
            node.card_type = CARD_TYPE_FOLDER
            node.module = None
            return
        children = (
            await self.session.execute(
                select(NavNode.id).where(NavNode.parent_id == node.id, NavNode.is_delete.is_(False))
            )
        ).scalars().all()
        if children:
            raise ValidationFailed(
                f"В папке лежат карточки ({len(children)}) — перенесите или удалите их, "
                "прежде чем делать страницу из папки",
                code="folder_not_empty",
            )
        if not node.module:
            raise ValidationFailed("Карточке нужен модуль", code="module_required")
        node.card_type = CARD_TYPE_CARD

    async def _move(self, node: NavNode, parent_id: int | None, viewer: Viewer) -> None:
        if parent_id is None:
            if not viewer.is_superadmin:
                raise ForbiddenAction(
                    "Переместить на верхний уровень может только суперадмин", code="not_your_tree"
                )
            node.parent_id = None
        else:
            if parent_id == node.id:
                raise ValidationFailed("Карточка не может быть родителем самой себе", code="cycle")
            parent = await self._require_parent(parent_id, viewer)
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

