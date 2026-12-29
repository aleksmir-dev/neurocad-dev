# neurocad_dev/catalog/router.py

"""``/catalog`` — модуль «Каталог страниц».

Дерево каталога — один JSON в ``nc_catalog_trees(nav_id, title, tree, updated_at)``:

    {"items": [
        {"title": "Введение", "nav_id": 12},
        {"title": "Руководство", "children": [{"title": "Установка", "nav_id": 13}]}
    ]}

* ветка с ``nav_id`` — ссылка на карточку модуля ``blog`` (контент — там);
* ветка с ``children`` — папка каталога (``nav_id`` может не быть);
* меню модуля — один пункт: название каталога (``title``) → дерево страниц.

Инструменты LLM (tool_use из чата; ``POST /catalog/tools/call``):
  ``catalog_get_tree``     — прочитать дерево каталога;
  ``catalog_set_tree``     — записать дерево целиком (JSON);
  ``catalog_from_folder``  — построить каталог из папки навигатора
                             (создать карточки blog для её карточек);
  ``catalog_add_page``     — создать карточку blog и добавить в дерево;
  ``catalog_link_page``    — прицепить существующую карточку blog;
  ``catalog_move``         — перенести ветку (по пути или nav_id);
  ``catalog_remove``       — убрать ветку из дерева (карточка остаётся).

Права: ``access(can_read)`` на карточку каталога; правка дерева — ``can_write``.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.nav.models import NavNode
from neurocad_dev.back.nav.service import Viewer

__all__ = [
    "MODULE_NAME",
    "TITLE",
    "VERSION",
    "DESCRIPTION",
    "ICON",
    "UI_PATH",
    "MENU_KEY",
    "TREE_TABLE",
    "build_router",
    "tools",
]

MODULE_NAME = "catalog"
TITLE = "Каталог страниц"
VERSION = "0.1.0"
DESCRIPTION = "Дерево страниц (оглавление): ссылается на карточки «HTML-страница»; правка — агентом из чата"
ICON = "book"
UI_PATH = "/catalog"
MENU_KEY = "catalog"

#: одна таблица модуля, экземпляр — колонкой nav_id
TREE_TABLE = "nc_catalog_trees"

#: Ключ настройки «меню leftsidebar» каталога в nc_settings (JSON).
SIDEBAR_SETTING_KEY = "module.catalog.sidebar_menu"

#: Строка «Страницы каталога» — авто-дерево страниц; её можно включить/выключить.
SIDEBAR_PAGES_KEY = "pages"


def default_sidebar_menu() -> dict[str, Any]:
    """Меню leftsidebar по умолчанию: только «Страницы каталога» (вкл)."""
    return {
        "items": [
            {"key": SIDEBAR_PAGES_KEY, "title": "Страницы каталога", "slug": "", "enabled": True},
        ]
    }


def normalise_sidebar_menu(raw: Any) -> dict[str, Any]:
    """Привести меню leftsidebar к виду ``{items: [{key,title,slug,enabled}]}``.

    Строка «Страницы каталога» (key=pages) есть всегда (вкл/выкл); остальные —
    произвольные пункты меню со slug (пустой slug допустим — тогда это
    заголовок-разделитель? нет: без slug пункт не сохранён).
    """
    items_in = raw.get("items") if isinstance(raw, dict) else None
    if not isinstance(items_in, list):
        return default_sidebar_menu()
    out: list[dict[str, Any]] = []
    pages: dict[str, Any] | None = None
    for i, it in enumerate(items_in):
        if not isinstance(it, dict):
            continue
        key = str(it.get("key") or "").strip()
        title = str(it.get("title") or "").strip()
        slug = str(it.get("slug") or "").strip()
        enabled = bool(it.get("enabled", True))
        if key == SIDEBAR_PAGES_KEY:
            pages = {
                "key": SIDEBAR_PAGES_KEY,
                "title": title or "Страницы каталога",
                "slug": "",
                "enabled": enabled,
            }
            continue
        if not title and not slug:
            continue
        out.append(
            {
                "key": key if key and key != SIDEBAR_PAGES_KEY else f"item-{i + 1}",
                "title": title or slug,
                "slug": slug,
                "enabled": enabled,
            }
        )
    if pages is None:
        pages = {"key": SIDEBAR_PAGES_KEY, "title": "Страницы каталога", "slug": "", "enabled": True}
    return {"items": [pages, *out]}


def _node_config(node: NavNode) -> dict[str, Any]:
    """config карточки-экземпляра (JSON) как dict."""
    try:
        cfg = json.loads(node.config) if node.config else {}
    except (TypeError, ValueError):
        cfg = {}
    return cfg if isinstance(cfg, dict) else {}


async def _put_node_config(session: AsyncSession, node: NavNode, patch: dict[str, Any]) -> None:
    """Слить patch в config карточки-экземпляра и сохранить."""
    cfg = _node_config(node)
    cfg.update(patch)
    node.config = json.dumps(cfg, ensure_ascii=False)
    await session.commit()


async def get_sidebar_menu(session: AsyncSession, nav_id: int) -> dict[str, Any]:
    """Меню leftsidebar экземпляра каталога (config карточки; или по умолчанию)."""
    node = await session.get(NavNode, nav_id)
    if node is None:
        return default_sidebar_menu()
    data = _node_config(node).get("sidebar_menu")
    if not isinstance(data, dict):
        return default_sidebar_menu()
    return normalise_sidebar_menu(data)


async def set_sidebar_menu(session: AsyncSession, nav_id: int, data: dict[str, Any]) -> dict[str, Any]:
    """Сохранить меню leftsidebar экземпляра каталога в его config."""
    node = await _node(session, nav_id)
    norm = normalise_sidebar_menu(data)
    await _put_node_config(session, node, {"sidebar_menu": norm})
    return norm


#: Настройки модуля «Каталог страниц» — НЕТ общих (только у экземпляра,
#: в его config: random_start, sidebar_menu). SETTINGS модуля не объявляем.


def _now() -> str:
    return datetime.now(UTC).isoformat()


async def random_start_enabled(session: AsyncSession, manager: AuthManager, nav_id: int | None = None) -> bool:
    """Включена ли у экземпляра каталога «случайная страница при каждом открытии».

    Настройка — на экземпляр: ``config.random_start`` карточки каталога.
    Без ``nav_id`` (например, для списка посадочных) — False.
    """
    if not nav_id:
        return False
    node = await session.get(NavNode, nav_id)
    if node is None:
        return False
    return bool(_node_config(node).get("random_start"))


def _empty_tree() -> dict[str, Any]:
    return {"items": []}


def _normalise_tree(tree: Any) -> dict[str, Any]:
    """Привести дерево к виду ``{"items": [...]}`` и проверить форму веток."""
    if isinstance(tree, list):
        tree = {"items": tree}
    if not isinstance(tree, dict) or not isinstance(tree.get("items"), list):
        raise HTTPException(status_code=400, detail="Дерево: нужен {\"items\": [...]}")

    def clean(items: list[Any]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for item in items:
            if not isinstance(item, dict):
                continue
            node: dict[str, Any] = {"title": str(item.get("title") or "").strip() or "Без названия"}
            if item.get("nav_id") is not None:
                try:
                    node["nav_id"] = int(item["nav_id"])
                except (TypeError, ValueError):
                    pass
            kids = item.get("children")
            if isinstance(kids, list) and kids:
                node["children"] = clean(kids)
            out.append(node)
        return out

    out: dict[str, Any] = {"items": clean(tree["items"])}
    # страница по умолчанию (какая открывается, если выбрана карточка каталога)
    default_id = tree.get("default_nav_id")
    if default_id is not None:
        try:
            out["default_nav_id"] = int(default_id)
        except (TypeError, ValueError):
            pass
    return out


def _find(items: list[dict[str, Any]], nav_id: int) -> tuple[list[dict[str, Any]], int] | None:
    """Найти ветку по nav_id → (список-родитель, индекс)."""
    for i, item in enumerate(items):
        if item.get("nav_id") == nav_id:
            return items, i
        kids = item.get("children")
        if isinstance(kids, list):
            found = _find(kids, nav_id)
            if found is not None:
                return found
    return None


def _all_nav_ids(items: list[dict[str, Any]]) -> set[int]:
    ids: set[int] = set()
    for item in items:
        if isinstance(item.get("nav_id"), int):
            ids.add(item["nav_id"])
        kids = item.get("children")
        if isinstance(kids, list):
            ids |= _all_nav_ids(kids)
    return ids


class SidebarMenuIn(BaseModel):
    items: list[dict[str, Any]] = Field(default_factory=list)


class DefaultPageIn(BaseModel):
    page_nav_id: int | None = None


class TreeIn(BaseModel):
    items: list[dict[str, Any]] = Field(default_factory=list)


class FromFolderIn(BaseModel):
    folder_id: int | None = None
    title_from_folder: bool = True


class AddPageIn(BaseModel):
    title: str
    parent_nav_id: int | None = None
    """если True — карточка blog создаётся в навигаторе под этим родителем-папкой"""


class LinkPageIn(BaseModel):
    page_nav_id: int
    title: str | None = None
    parent_nav_id: int | None = None


class MoveIn(BaseModel):
    nav_id: int
    parent_nav_id: int | None = None


class RemoveIn(BaseModel):
    nav_id: int


class ToolCallIn(BaseModel):
    name: str
    input: dict[str, Any] = Field(default_factory=dict)
    nav_id: int | None = None


async def _session_dep(request: Request):
    manager: AuthManager = request.app.state.auth
    gen = manager.get_session().__aiter__()
    session: AsyncSession = await gen.__anext__()
    try:
        yield session
    finally:
        await gen.aclose()


async def ensure_table(session: AsyncSession) -> None:
    await session.execute(
        text(
            f"CREATE TABLE IF NOT EXISTS {TREE_TABLE} ("
            "nav_id INTEGER PRIMARY KEY, title TEXT, tree TEXT, updated_at TEXT)"
        )
    )
    await session.commit()


async def _node(session: AsyncSession, nav_id: int) -> NavNode:
    node = await session.get(NavNode, nav_id)
    if node is None or node.is_delete:
        raise HTTPException(status_code=404, detail="Карточка не найдена")
    if node.module != MODULE_NAME:
        raise HTTPException(status_code=400, detail="Карточка не относится к модулю «Каталог страниц»")
    return node


async def _access(request: Request, session: AsyncSession, nav_id: int) -> tuple[NavNode, Any]:
    manager: AuthManager = request.app.state.auth
    node = await _node(session, nav_id)
    user = await manager.resolve_user(session, request)
    access = await manager.nav_service(session).access(node, Viewer(user))
    if not access.can_read:
        raise HTTPException(status_code=403, detail="Нет доступа к карточке")
    return node, access


#: Модули-«страницы»: карточки этих модулей в папке каталога = страницы каталога.
PAGE_MODULES = ("blog", "htmltemplate")


async def page_tree_for_instance(session: AsyncSession, catalog_node: NavNode) -> dict[str, Any]:
    """Дерево каталога = страницы (blog/htmltemplate) из папки, где лежит каталог.

    Каталог-экземпляр и папки не входят; порядок — sort_order, id карточек.
    Страницы берутся из его папки (``parent_id`` каталога), вложенность не
    разворачивается. Возвращает ``{"items": [{"title","nav_id"}], "default_nav_id": ...}``.
    """
    from sqlalchemy import select as _select

    parent_id = catalog_node.parent_id
    if parent_id is None:
        return {"items": []}
    rows = (
        await session.execute(
            _select(NavNode)
            .where(
                NavNode.parent_id == parent_id,
                NavNode.is_delete.is_(False),
                NavNode.module.in_(PAGE_MODULES),
            )
            .order_by(NavNode.sort_order, NavNode.id)
        )
    ).scalars().all()
    items = [
        {"title": r.name or r.slug or "", "nav_id": r.id}
        for r in rows
        if r.id != catalog_node.id and r.module in PAGE_MODULES
    ]
    tree: dict[str, Any] = {"items": items}
    if items:
        tree["default_nav_id"] = items[0]["nav_id"]
    return tree


async def _get_row(session: AsyncSession, nav_id: int) -> dict[str, Any]:
    await ensure_table(session)
    res = await session.execute(
        text(f"SELECT nav_id, title, tree, updated_at FROM {TREE_TABLE} WHERE nav_id = :nav"),
        {"nav": nav_id},
    )
    row = res.mappings().first()
    if row is None:
        return {"nav_id": nav_id, "title": "", "tree": _empty_tree(), "updated_at": None}
    try:
        tree = json.loads(row["tree"] or "{}")
    except json.JSONDecodeError:
        tree = _empty_tree()
    return {
        "nav_id": nav_id,
        "title": row["title"] or "",
        "tree": _normalise_tree(tree),
        "updated_at": row["updated_at"],
    }


def _page_nodes_order(items: list[dict[str, Any]]) -> list[int]:
    """nav_id страниц каталога в порядке дерева (обход в глубину)."""
    out: list[int] = []
    for it in items or []:
        if not isinstance(it, dict):
            continue
        nid = it.get("nav_id")
        if isinstance(nid, int):
            out.append(nid)
        kids = it.get("children")
        if isinstance(kids, list):
            out.extend(_page_nodes_order(kids))
    return out


def _with_slugs(items: list[dict[str, Any]], slug_by_id: dict[int, str]) -> list[dict[str, Any]]:
    """Копия дерева каталога, где у веток-страниц добавлен ``slug`` карточки.

    Нужно, чтобы ссылки в сайдбаре вели на ЧПУ статьи (/blog/p/<slug>), а не
    на /core/catalog/<id>/page/<navId>.
    """
    out: list[dict[str, Any]] = []
    for it in items or []:
        if not isinstance(it, dict):
            continue
        node = dict(it)
        nid = it.get("nav_id")
        if isinstance(nid, int) and slug_by_id.get(nid):
            node["slug"] = slug_by_id[nid]
        kids = it.get("children")
        if isinstance(kids, list) and kids:
            node["children"] = _with_slugs(kids, slug_by_id)
        out.append(node)
    return out


async def entries_for_tree(session: AsyncSession, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Страницы каталога (плоско, в порядке дерева) с данными для карточек:
    ``{nav_id, title, description, slug, date, views, cover}``."""
    from neurocad_dev.back.nav.models import NavNode
    from neurocad_dev.blog.router import _views_of

    ids = _page_nodes_order(items)
    if not ids:
        return []
    rows = (
        await session.execute(select(NavNode).where(NavNode.id.in_(ids), NavNode.is_delete.is_(False)))
    ).scalars().all()
    by_id = {n.id: n for n in rows}
    out: list[dict[str, Any]] = []
    for nid in ids:
        node = by_id.get(nid)
        if node is None:
            continue
        views = 0
        try:
            views = await _views_of(session, node.id)
        except Exception:  # noqa: BLE001 — таблицы страниц может ещё не быть
            views = 0
        created = getattr(node, "created_at", None)
        out.append(
            {
                "nav_id": node.id,
                "title": node.name or "",
                "description": node.description or "",
                "slug": node.slug or "",
                "date": created.isoformat() if created else None,
                "views": views,
                "cover": f"/api/blog/cover/{node.id}.svg",
            }
        )
    return out


async def _put_row(session: AsyncSession, nav_id: int, title: str | None, tree: dict[str, Any]) -> dict[str, Any]:
    await ensure_table(session)
    current = await _get_row(session, nav_id)
    new_title = current["title"] if title is None else title
    new_tree = _normalise_tree(tree)
    now = _now()
    exists = current["updated_at"] is not None
    if not exists:
        await session.execute(
            text(
                f"INSERT INTO {TREE_TABLE} (nav_id, title, tree, updated_at) "
                "VALUES (:nav, :title, :tree, :updated)"
            ),
            {"nav": nav_id, "title": new_title, "tree": json.dumps(new_tree, ensure_ascii=False), "updated": now},
        )
    else:
        await session.execute(
            text(
                f"UPDATE {TREE_TABLE} SET title = :title, tree = :tree, updated_at = :updated WHERE nav_id = :nav"
            ),
            {"nav": nav_id, "title": new_title, "tree": json.dumps(new_tree, ensure_ascii=False), "updated": now},
        )
    await session.commit()
    return {"nav_id": nav_id, "title": new_title, "tree": new_tree, "updated_at": now}


def _tool_specs() -> list[dict[str, Any]]:
    return [
        {
            "name": "catalog_get_tree",
            "description": "Прочитать дерево каталога страниц этой карточки (JSON {\"items\": [{title, nav_id, children}]}).",
            "input_schema": {"type": "object", "properties": {}},
        },
        {
            "name": "catalog_set_tree",
            "description": (
                "Заменить дерево каталога целиком. items — ветки {title, nav_id?, children?}; "
                "nav_id — карточка модуля blog."
            ),
            "input_schema": {
                "type": "object",
                "properties": {
                    "items": {"type": "array", "description": "Ветки дерева", "items": {"type": "object"}},
                },
                "required": ["items"],
            },
        },
        {
            "name": "catalog_from_folder",
            "description": (
                "Построить каталог из папки навигатора: для каждой карточки папки создать карточку "
                "blog и включить её в дерево (вложенные папки — вложенные ветки). "
                "Если folder_id не задан — из текущего дерева навигатора."
            ),
            "input_schema": {
                "type": "object",
                "properties": {"folder_id": {"type": "integer", "description": "ID папки навигатора"}},
            },
        },
        {
            "name": "catalog_add_page",
            "description": "Создать новую карточку «HTML-страница» и добавить её в дерево каталога.",
            "input_schema": {
                "type": "object",
                "properties": {
                    "title": {"type": "string", "description": "Название страницы"},
                    "parent_nav_id": {"type": "integer", "description": "Ветка-родитель в дереве (nav_id папки/страницы)"},
                },
                "required": ["title"],
            },
        },
        {
            "name": "catalog_link_page",
            "description": "Добавить в дерево каталога существующую карточку «HTML-страница» (по её nav_id).",
            "input_schema": {
                "type": "object",
                "properties": {
                    "page_nav_id": {"type": "integer", "description": "nav_id карточки blog"},
                    "title": {"type": "string", "description": "Подпись в дереве (по умолчанию имя карточки)"},
                    "parent_nav_id": {"type": "integer", "description": "Ветка-родитель в дереве"},
                },
                "required": ["page_nav_id"],
            },
        },
        {
            "name": "catalog_move",
            "description": "Перенести ветку дерева (по nav_id) в указанный родитель (parent_nav_id; пусто — в корень).",
            "input_schema": {
                "type": "object",
                "properties": {
                    "nav_id": {"type": "integer"},
                    "parent_nav_id": {"type": "integer"},
                },
                "required": ["nav_id"],
            },
        },
        {
            "name": "catalog_set_default",
            "description": "Задать страницу каталога по умолчанию (которая откроется при входе в каталог).",
            "input_schema": {
                "type": "object",
                "properties": {"page_nav_id": {"type": "integer", "description": "nav_id страницы из дерева"}},
                "required": ["page_nav_id"],
            },
        },
        {
            "name": "catalog_remove",
            "description": "Убрать ветку из дерева каталога (сама карточка blog остаётся в навигаторе).",
            "input_schema": {
                "type": "object",
                "properties": {"nav_id": {"type": "integer"}},
                "required": ["nav_id"],
            },
        },
    ]


def tools() -> list[dict[str, Any]]:
    return _tool_specs()


def build_router(manager: AuthManager) -> APIRouter:
    router = APIRouter(prefix="/api/catalog", tags=["catalog"])

    def nav_service(session: AsyncSession):
        return manager.nav_service(session)

    async def viewer(request: Request, session: AsyncSession) -> Viewer:
        return Viewer(await manager.resolve_user(session, request))

    @router.get("/tools")
    async def tool_list() -> dict[str, Any]:
        return {"module": MODULE_NAME, "tools": _tool_specs()}

    @router.get("/menu")
    async def menu_meta(
        request: Request,
        nav_id: int = Query(...),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        """Пункт меню экземпляра каталога: название каталога + дерево страниц."""
        node, access = await _access(request, session, nav_id)
        row = await _get_row(session, nav_id)
        # название экземпляра — из имени карточки (его меняют в навигаторе);
        # row["title"] — старый заголовок из nc_catalog_trees (fallback)
        title = node.name or row["title"] or "Каталог"
        # свойства экземпляра (config карточки): «страничный режим» — каталог
        # показывается списком статей (карточки с обложками и пагинацией)
        try:
            cfg = json.loads(node.config) if node.config else {}
        except (TypeError, ValueError):
            cfg = {}
        paged = bool(cfg.get("paged")) if isinstance(cfg, dict) else False
        # страницы каталога = карточки из той же папки навигатора, что и каталог
        live_tree = await page_tree_for_instance(session, node)
        items = live_tree.get("items") or []
        entries = await entries_for_tree(session, items) if paged else []
        tree_out = live_tree
        if entries:
            # у веток-страниц — slug карточки: ссылки в меню/сайдбаре → ЧПУ /blog/p/<slug>
            slug_by_id = {e["nav_id"]: e["slug"] for e in entries if e.get("slug")}
            tree_out = {**live_tree, "items": _with_slugs(items, slug_by_id)}
        return {
            "nav_id": nav_id,
            "title": title,
            "description": node.description or "",
            "can_write": bool(access.can_write),
            "tree": tree_out,
            "default_nav_id": live_tree.get("default_nav_id"),
            "random_start": await random_start_enabled(session, manager, nav_id),
            "sidebar": await get_sidebar_menu(session, nav_id),
            "paged": paged,
            "entries": entries,
        }

    @router.get("/lookup")
    async def lookup(
        request: Request,
        page_nav_id: int = Query(..., description="id карточки HTML-страницы"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        """В какой каталог входит страница: ``{catalog_nav_id}`` или ``null``.

        Нужно экрану карточки «HTML-страница», открытой из Навигатора: если она
        связана с экземпляром «Каталог страниц», открывается каталог (со своим
        меню); если нет — страница без меню и «Настройки» → свойства карточки.
        Учитываются только каталоги, доступные зрителю на чтение.
        """
        # страницы каталога = карточки его папки (page_tree_for_instance):
        # ищем карточку-каталог в той же папке, что и страница, у которой
        # страница входит в дерево (сосед по папке).
        page = await session.get(NavNode, page_nav_id)
        if page is not None and not page.is_delete and page.parent_id is not None:
            from sqlalchemy import select as _sel

            cats = (
                await session.execute(
                    _sel(NavNode).where(
                        NavNode.parent_id == page.parent_id,
                        NavNode.module == MODULE_NAME,
                        NavNode.is_delete.is_(False),
                    )
                )
            ).scalars().all()
            for cat in cats:
                try:
                    tree = await page_tree_for_instance(session, cat)
                except Exception:  # noqa: BLE001
                    continue
                if page_nav_id not in (tree.get("items") and [i.get("nav_id") for i in tree["items"]] or []):
                    continue
                try:
                    _, access = await _access(request, session, int(cat.id))
                except HTTPException:
                    continue
                if access.can_read:
                    return {"catalog_nav_id": int(cat.id)}
        return {"catalog_nav_id": None}

    @router.get("/instance-settings")
    async def instance_settings_get(
        nav_id: int = Query(..., description="id экземпляра каталога"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
        _admin: Any = Depends(manager.current_admin()),  # noqa: B008
    ) -> dict[str, Any]:
        """Настройки экземпляра каталога (config карточки): random_start, paged."""
        node = await _node(session, nav_id)
        cfg = _node_config(node)
        return {
            "nav_id": nav_id,
            "random_start": bool(cfg.get("random_start")),
            "paged": bool(cfg.get("paged")),
        }

    @router.put("/instance-settings")
    async def instance_settings_put(
        payload: dict[str, Any],
        nav_id: int = Query(..., description="id экземпляра каталога"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
        _admin: Any = Depends(manager.current_admin()),  # noqa: B008
    ) -> dict[str, Any]:
        """Сохранить настройки экземпляра каталога в config карточки."""
        node = await _node(session, nav_id)
        patch: dict[str, Any] = {}
        if "random_start" in payload:
            patch["random_start"] = bool(payload.get("random_start"))
        if "paged" in payload:
            patch["paged"] = bool(payload.get("paged"))
        if patch:
            await _put_node_config(session, node, patch)
        cfg = _node_config(node)
        return {
            "nav_id": nav_id,
            "random_start": bool(cfg.get("random_start")),
            "paged": bool(cfg.get("paged")),
        }

    @router.get("/sidebar-menu")
    async def sidebar_menu_get(
        request: Request,
        nav_id: int = Query(..., description="id экземпляра каталога"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        """Меню leftsidebar экземпляра каталога (config карточки) — читать можно
        всем, у кого есть доступ к карточке (в т.ч. гостю): меню — часть экрана."""
        await _access(request, session, nav_id)
        return await get_sidebar_menu(session, nav_id)

    @router.put("/sidebar-menu")
    async def sidebar_menu_put(
        payload: SidebarMenuIn,
        nav_id: int = Query(..., description="id экземпляра каталога"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
        _admin: Any = Depends(manager.current_admin()),  # noqa: B008
    ) -> dict[str, Any]:
        """Сохранить меню leftsidebar экземпляра каталога (config карточки)."""
        return await set_sidebar_menu(session, nav_id, payload.model_dump())

    @router.get("/tree")
    async def get_tree(
        request: Request,
        nav_id: int = Query(...),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        node, _ = await _access(request, session, nav_id)
        row = await _get_row(session, nav_id)
        live_tree = await page_tree_for_instance(session, node)
        return {
            "nav_id": nav_id,
            "title": node.name or row["title"],
            "tree": live_tree,
            "default_nav_id": live_tree.get("default_nav_id"),
            "random_start": await random_start_enabled(session, manager, nav_id),
        }

    @router.put("/tree")
    async def put_tree(
        payload: TreeIn,
        request: Request,
        nav_id: int = Query(...),
        title: str | None = Query(None),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        _, access = await _access(request, session, nav_id)
        if not access.can_write:
            raise HTTPException(status_code=403, detail="Нет права изменять каталог")
        saved = await _put_row(session, nav_id, title, {"items": payload.items})
        return {"ok": True, **saved}

    @router.put("/default")
    async def put_default(
        payload: DefaultPageIn,
        request: Request,
        nav_id: int = Query(...),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        """Страница каталога по умолчанию (открывается, когда выбрана карточка каталога)."""
        _, access = await _access(request, session, nav_id)
        if not access.can_write:
            raise HTTPException(status_code=403, detail="Нет права изменять каталог")
        row = await _get_row(session, nav_id)
        tree = dict(row["tree"])
        if payload.page_nav_id is None:
            tree.pop("default_nav_id", None)
        else:
            if int(payload.page_nav_id) not in _all_nav_ids(tree["items"]):
                raise HTTPException(status_code=400, detail="Страницы нет в дереве каталога")
            tree["default_nav_id"] = int(payload.page_nav_id)
        saved = await _put_row(session, nav_id, None, tree)
        return {"ok": True, "default_nav_id": saved["tree"].get("default_nav_id"), "tree": saved["tree"]}

    # ---- инструменты LLM ------------------------------------------------

    @router.post("/tools/call")
    async def tool_call(
        payload: ToolCallIn,
        request: Request,
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        args = dict(payload.input or {})
        nav_id = int(args.get("catalog_nav_id") or payload.nav_id or 0)
        if nav_id <= 0:
            raise HTTPException(status_code=400, detail="catalog_nav_id обязателен (карточка каталога)")
        node, access = await _access(request, session, nav_id)
        who = await viewer(request, session)

        if payload.name == "catalog_get_tree":
            row = await _get_row(session, nav_id)
            return {"result": {"nav_id": nav_id, "title": row["title"] or node.name, "tree": row["tree"]}}

        if not access.can_write:
            raise HTTPException(status_code=403, detail="Нет права изменять каталог")

        row = await _get_row(session, nav_id)
        tree = row["tree"]
        items: list[dict[str, Any]] = tree["items"]

        if payload.name == "catalog_set_tree":
            new_items = args.get("items")
            if not isinstance(new_items, list):
                raise HTTPException(status_code=400, detail="items обязателен (массив)")
            saved = await _put_row(session, nav_id, None, {"items": new_items})
            return {"result": {"saved": True, "tree": saved["tree"]}}

        if payload.name == "catalog_add_page":
            title = str(args.get("title") or "").strip()
            if not title:
                raise HTTPException(status_code=400, detail="title обязателен")
            created = await nav_service(session).create(
                who,
                name=title,
                module="blog",
                parent_id=(args.get("parent_nav_id") or (node.parent_id if node.parent_id else None)),
                card_type="card",
            )
            new_nav_id = int(created["id"])
            branch = {"title": title, "nav_id": new_nav_id}
            parent_id = args.get("parent_nav_id")
            if parent_id is not None:
                found = _find(items, int(parent_id))
                if found is not None:
                    parent_item = found[0][found[1]]
                    parent_item.setdefault("children", []).append(branch)
                else:
                    items.append(branch)
            else:
                items.append(branch)
            saved = await _put_row(session, nav_id, None, {"items": items})
            return {"result": {"page_nav_id": new_nav_id, "tree": saved["tree"]}}

        if payload.name == "catalog_link_page":
            page_nav_id = int(args.get("page_nav_id") or 0)
            page = await session.get(NavNode, page_nav_id)
            if page is None or page.is_delete or page.module != "blog":
                raise HTTPException(status_code=400, detail="Это не карточка «HTML-страница»")
            title = str(args.get("title") or page.name)
            branch = {"title": title, "nav_id": page_nav_id}
            parent_id = args.get("parent_nav_id")
            if parent_id is not None:
                found = _find(items, int(parent_id))
                if found is not None:
                    found[0][found[1]].setdefault("children", []).append(branch)
                else:
                    items.append(branch)
            else:
                items.append(branch)
            saved = await _put_row(session, nav_id, None, {"items": items})
            return {"result": {"linked": True, "tree": saved["tree"]}}

        if payload.name == "catalog_move":
            target_id = int(args.get("nav_id") or 0)
            found = _find(items, target_id)
            if found is None:
                raise HTTPException(status_code=404, detail="Ветка не найдена в дереве")
            parent_list, idx = found
            branch = parent_list.pop(idx)
            parent_id = args.get("parent_nav_id")
            if parent_id is not None:
                target_found = _find(items, int(parent_id))
                if target_found is None:
                    parent_list.insert(idx, branch)
                    raise HTTPException(status_code=404, detail="Родитель не найден в дереве")
                target_found[0][target_found[1]].setdefault("children", []).append(branch)
            else:
                items.append(branch)
            saved = await _put_row(session, nav_id, None, {"items": items})
            return {"result": {"moved": True, "tree": saved["tree"]}}

        if payload.name == "catalog_set_default":
            page_nav_id = int(args.get("page_nav_id") or 0)
            if page_nav_id not in _all_nav_ids(items):
                raise HTTPException(status_code=400, detail="Страницы нет в дереве каталога")
            tree = {"items": items, "default_nav_id": page_nav_id}
            saved = await _put_row(session, nav_id, None, tree)
            return {"result": {"default_nav_id": page_nav_id, "tree": saved["tree"]}}

        if payload.name == "catalog_remove":
            target_id = int(args.get("nav_id") or 0)
            found = _find(items, target_id)
            if found is None:
                raise HTTPException(status_code=404, detail="Ветка не найдена в дереве")
            parent_list, idx = found
            parent_list.pop(idx)
            saved = await _put_row(session, nav_id, None, {"items": items})
            return {"result": {"removed": True, "tree": saved["tree"]}}

        if payload.name == "catalog_from_folder":
            folder_id = args.get("folder_id")
            parent: NavNode | None = None
            if folder_id is not None:
                parent = await session.get(NavNode, int(folder_id))
                if parent is None or parent.is_delete:
                    raise HTTPException(status_code=404, detail="Папка не найдена")
                if parent.card_type not in ("folder", "link"):
                    raise HTTPException(status_code=400, detail="Это не папка навигатора")
            else:
                # папка родителя карточки каталога (или верхний уровень)
                if node.parent_id is not None:
                    parent = await session.get(NavNode, node.parent_id)
            svc = nav_service(session)

            async def build(pid: int | None) -> list[dict[str, Any]]:
                from sqlalchemy import select as sa_select

                stmt = (
                    sa_select(NavNode)
                    .where(
                        NavNode.parent_id == pid if pid is not None else NavNode.parent_id.is_(None),
                        NavNode.is_delete.is_(False),
                        NavNode.id != nav_id,
                    )
                    .order_by(NavNode.sort_order, NavNode.name)
                )
                rows = (await session.execute(stmt)).scalars().all()
                branches: list[dict[str, Any]] = []
                for r in rows:
                    acc = await svc.access(r, who)
                    if not acc.can_read:
                        continue
                    if r.card_type in ("folder", "link"):
                        kids = await build(r.id)
                        branches.append({"title": r.name, "children": kids} if kids else {"title": r.name})
                    elif r.module == "blog":
                        branches.append({"title": r.name, "nav_id": r.id})
                    elif r.module == "webapp":
                        # чужой webapp не раскрываем (он непрозрачен)
                        continue
                return branches

            new_items = await build(parent.id if parent is not None else None)
            saved = await _put_row(session, nav_id, None, {"items": new_items})
            return {"result": {"from_folder": parent.id if parent is not None else None, "tree": saved["tree"]}}

        raise HTTPException(status_code=400, detail=f"Неизвестный инструмент: {payload.name}")

    return router
