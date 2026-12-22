# neurocad_dev/blog/router.py

"""``/blog`` — модуль «Блог» (страницы статей): CRUD страницы + инструменты LLM.

Данные живут в одной таблице модуля ``nc_blog_pages`` с колонкой
``nav_id`` (экземпляр — строка): ``(nav_id, id, title, html, updated_at)``.
Одна карточка — один набор страниц (``WHERE nav_id = ?``).

Права: читать страницу можно при ``access(can_read)`` на карточку (владелец,
суперадмин, роль на карточке/общий домен), писать — при ``can_write``.

Инструменты LLM (их вызывает чат при ``tool_use`` — см. ``/blog/tools``):
``html_page_get``, ``html_page_set``, ``html_page_append``. Сам редактор в UI
не нужен: страницу создаёт и правит модель по просьбе пользователя в чате.
"""

from __future__ import annotations

import re

import json
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from sqlalchemy import select, text

from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.nav.models import NavNode
from neurocad_dev.back.nav.service import Viewer

__all__ = ["MODULE_NAME", "TITLE", "ICON", "UI_PATH", "MENU", "PAGES_TABLE", "ensure_pages_table", "build_router", "build_public_router", "tools"]

MODULE_NAME = "blog"
TITLE = "Блог"
VERSION = "0.1.0"
DESCRIPTION = "Страницы статей: создаёт и правит ассистент из чата"
ICON = "code"
UI_PATH = "/blog"

#: Меню модуля «Блог» (одинаково для всех экземпляров): назад в
#: Навигатор своего webapp + сама страница (текущая карточка).
MENU: list[dict[str, object]] = [
    {"key": "navigator", "title": "Навигатор", "path": "/", "icon": "grid", "end": True},
]

#: таблица страниц модуля: одна таблица на модуль, экземпляр — колонкой nav_id
#: (вместо отдельных таблиц с префиксом элемента).
PAGES_TABLE = "nc_blog_pages"


def _now() -> str:
    return datetime.now(UTC).isoformat()


class PageIn(BaseModel):
    title: str = Field(default="", max_length=200)
    html: str = ""


class ToolCallIn(BaseModel):
    """Вызов инструмента LLM от клиента чата."""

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


async def _viewer(request: Request, session: AsyncSession) -> Viewer:
    manager: AuthManager = request.app.state.auth
    user = await manager.resolve_user(session, request)
    return Viewer(user)


async def _node(session: AsyncSession, nav_id: int) -> NavNode:
    node = await session.get(NavNode, nav_id)
    if node is None or node.is_delete:
        raise HTTPException(status_code=404, detail="Карточка не найдена")
    if node.module != MODULE_NAME:
        raise HTTPException(status_code=400, detail="Карточка не относится к модулю «Блог»")
    return node


async def _access(request: Request, session: AsyncSession, nav_id: int) -> tuple[NavNode, Any]:
    manager: AuthManager = request.app.state.auth
    node = await _node(session, nav_id)
    who = await _viewer(request, session)
    access = await manager.nav_service(session).access(node, who)
    if not access.can_read:
        raise HTTPException(status_code=403, detail="Нет доступа к карточке")
    return node, access


async def _apply_card_template(session: AsyncSession, node: NavNode, html: str) -> str:
    """Если у карточки задан шаблон (``config.template_nav_id`` — карточка «Шаблон HTML»),
    содержимое страницы подставляется в слот шаблона, а его CSS добавляется в <head>."""
    if not html:
        return html
    try:
        config = json.loads(node.config) if node.config else {}
    except Exception:  # noqa: BLE001 - битый config не должен ронять рендер
        config = {}
    template_nav_id = config.get("template_nav_id") if isinstance(config, dict) else None
    if not template_nav_id:
        return html
    from neurocad_dev.htmltemplate.router import _get_template, apply_template

    row = await _get_template(session, int(template_nav_id), "index")
    if not row or not (row.get("html") or "").strip():
        return html
    return apply_template(row.get("html") or "", html, row.get("css") or "")


async def ensure_pages_table(session: AsyncSession) -> None:
    """Создать таблицу страниц модуля, если её ещё нет (идемпотентно)."""
    await session.execute(
        text(
            f"CREATE TABLE IF NOT EXISTS {PAGES_TABLE} ("
            "nav_id INTEGER NOT NULL, "
            "id TEXT NOT NULL, "
            "title TEXT, "
            "html TEXT, "
            "updated_at TEXT, "
            "views INTEGER NOT NULL DEFAULT 0, "
            "PRIMARY KEY (nav_id, id))"
        )
    )
    # старая таблица без счётчика просмотров — добавить колонку
    try:
        await session.execute(
            text(f"ALTER TABLE {PAGES_TABLE} ADD COLUMN views INTEGER NOT NULL DEFAULT 0")
        )
    except Exception:  # noqa: BLE001 — колонка уже есть
        pass
    await session.commit()


async def _bump_views(session: AsyncSession, nav_id: int, page_id: str = "index") -> int:
    """+1 просмотр страницы карточки (для страничного режима каталога)."""
    await ensure_pages_table(session)
    await session.execute(
        text(
            f"UPDATE {PAGES_TABLE} SET views = COALESCE(views, 0) + 1 "
            "WHERE nav_id = :nav AND id = :id"
        ),
        {"nav": nav_id, "id": page_id},
    )
    await session.commit()
    res = await session.execute(
        text(f"SELECT views FROM {PAGES_TABLE} WHERE nav_id = :nav AND id = :id"),
        {"nav": nav_id, "id": page_id},
    )
    v = res.scalar()
    return int(v or 0)


async def _views_of(session: AsyncSession, nav_id: int, page_id: str = "index") -> int:
    await ensure_pages_table(session)
    res = await session.execute(
        text(f"SELECT views FROM {PAGES_TABLE} WHERE nav_id = :nav AND id = :id"),
        {"nav": nav_id, "id": page_id},
    )
    return int(res.scalar() or 0)


async def _rows(session: AsyncSession, nav_id: int) -> list[dict[str, Any]]:
    await ensure_pages_table(session)
    result = await session.execute(
        text(f"SELECT nav_id, id, title, html, updated_at, views FROM {PAGES_TABLE} WHERE nav_id = :nav ORDER BY id"),
        {"nav": nav_id},
    )
    return [dict(row._mapping) for row in result]


async def _get_page(session: AsyncSession, nav_id: int, page_id: str = "index") -> dict[str, Any] | None:
    await ensure_pages_table(session)
    result = await session.execute(
        text(f"SELECT nav_id, id, title, html, updated_at, views FROM {PAGES_TABLE} WHERE nav_id = :nav AND id = :id"),
        {"nav": nav_id, "id": page_id},
    )
    row = result.mappings().first()
    return dict(row) if row else None


async def _put_page(session: AsyncSession, nav_id: int, page_id: str, title: str, html: str) -> dict[str, Any]:
    await ensure_pages_table(session)
    existing = await _get_page(session, nav_id, page_id)
    now = _now()
    if existing is None:
        await session.execute(
            text(
                f"INSERT INTO {PAGES_TABLE} (nav_id, id, title, html, updated_at) "
                "VALUES (:nav, :id, :title, :html, :updated)"
            ),
            {"nav": nav_id, "id": page_id, "title": title, "html": html, "updated": now},
        )
    else:
        await session.execute(
            text(
                f"UPDATE {PAGES_TABLE} SET title = :title, html = :html, updated_at = :updated "
                "WHERE nav_id = :nav AND id = :id"
            ),
            {"nav": nav_id, "id": page_id, "title": title, "html": html, "updated": now},
        )
    await session.commit()
    return {"id": page_id, "title": title, "html": html, "updated_at": now}


def _tool_specs() -> list[dict[str, Any]]:
    """Описания инструментов в формате Anthropic (tools) для передачи в чат."""
    return [
        {
            "name": "html_page_get",
            "description": (
                "Прочитать текущую HTML-страницу карточки модуля «Блог». "
                "Возвращает title и html (или пустую строку, если страницы ещё нет)."
            ),
            "input_schema": {
                "type": "object",
                "properties": {
                    "nav_id": {"type": "integer", "description": "ID карточки (nav_id)"},
                    "page_id": {"type": "string", "description": "id страницы, по умолчанию 'index'"},
                },
                "required": ["nav_id"],
            },
        },
        {
            "name": "html_page_set",
            "description": (
                "Создать или заменить HTML-страницу карточки (полный HTML-документ: "
                "<!DOCTYPE html>…). Используй, чтобы создать страницу или полностью переписать её."
            ),
            "input_schema": {
                "type": "object",
                "properties": {
                    "nav_id": {"type": "integer", "description": "ID карточки (nav_id)"},
                    "page_id": {"type": "string", "description": "id страницы, по умолчанию 'index'"},
                    "title": {"type": "string", "description": "Заголовок страницы"},
                    "html": {"type": "string", "description": "HTML-документ целиком"},
                },
                "required": ["nav_id", "html"],
            },
        },
        {
            "name": "html_page_append",
            "description": "Дописать HTML-фрагмент в конец страницы карточки (перед </body>, если тег есть).",
            "input_schema": {
                "type": "object",
                "properties": {
                    "nav_id": {"type": "integer", "description": "ID карточки (nav_id)"},
                    "page_id": {"type": "string", "description": "id страницы, по умолчанию 'index'"},
                    "html": {"type": "string", "description": "Фрагмент HTML для добавления"},
                },
                "required": ["nav_id", "html"],
            },
        },
    ]


def tools() -> list[dict[str, Any]]:
    """Публичный список инструментов модуля для чата."""
    return _tool_specs()


    # ---- старые адреса статей: /page/<YYYYMMDD>/<HHMMSS> --------------------
    # Карточка HTML-страницы может иметь ``slug`` (см. NC_NAV.SLUG). Старые
    # статьи нейрокада жили по /page/<дата>/<время>, и чтобы не потерять их в
    # Яндексе, тот же адрес отдаёт содержимое страницы напрямую (без SPA).
#: Обёртка статьи как на neurocad.ru (public.css): CSS статей написан с
#: префиксом ``.core-engine-lib-word-blocks .article`` — без этой обёртки
#: селекторы не срабатывают и страница показывается голым текстом.
_ARTICLE_WRAPPER_CSS = (
    "html{height:100%}"
    ".core-engine-lib-pages-public-body{margin:0;padding:0;width:100%;min-height:100vh;"
    "display:flex;flex-direction:column;background:#ffffff;font-family:system-ui,-apple-system,sans-serif;"
    "font-size:16px;line-height:1.6;color:#1e293b}"
    ".core-engine-lib-pages-public-page{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;"
    "width:100%;margin:0;padding:0}"
    ".core-engine-lib-pages-public-content{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;width:100%}"
    ".core-engine-lib-word-blocks{position:relative;flex:1 1 auto;min-height:0;width:100%;overflow:hidden}"
)


def _wrap_public_page(html: str) -> str:
    """Обернуть содержимое ``<body>`` как публичная страница neurocad.ru.

    ``<body><article class="article">…</article></body>`` →
    ``<body class="core-engine-lib-pages-public-body">
    <article class="core-engine-lib-pages-public-page core-engine-lib-word-blocks">
    <div class="core-engine-lib-pages-public-content">…</div></article></body>``
    + layout-CSS обёртки в ``<head>`` (если обёртки ещё нет).
    """
    if not html or "core-engine-lib-pages-public-page" in html:
        return html
    lower = html.lower()
    body_start = lower.find("<body")
    if body_start < 0:
        return html
    open_end = html.find(">", body_start) + 1
    if open_end <= 0:
        return html
    body_close = lower.rfind("</body>")
    inner_end = body_close if body_close >= 0 else len(html)
    content = html[open_end:inner_end]
    head_close = lower.find("</head>")
    style = f"<style>{_ARTICLE_WRAPPER_CSS}</style>"
    wrapped = (
        '<article class="core-engine-lib-pages-public-page core-engine-lib-word-blocks">'
        f'<div class="core-engine-lib-pages-public-content">{content}</div></article>'
    )
    out = html[:open_end] + wrapped + html[inner_end:]
    if head_close >= 0:
        out = out[:head_close] + style + out[head_close:]
    else:
        out = style + out
    # класс на body (без дублирования, если уже есть): трогаем только сам тег <body …>
    body_idx = out.lower().find("<body")
    body_tag_end = out.find(">", body_idx) + 1
    body_tag = out[body_idx:body_tag_end]
    if "core-engine-lib-pages-public-body" not in body_tag:
        if 'class="' in body_tag or "class='" in body_tag:
            new_tag = body_tag.replace("class=", 'class="core-engine-lib-pages-public-body ', 1)
        else:
            new_tag = body_tag[:-1] + ' class="core-engine-lib-pages-public-body">'
        out = out[:body_idx] + new_tag + out[body_tag_end:]
    return out


_TOP_NAV_SCRIPT = (
    "<script>(function(){document.addEventListener('click',function(e){"
    "var a=e.target&&e.target.closest?e.target.closest('a[href]'):null;if(!a)return;"
    "if(a.target==='_blank'||a.hasAttribute('download'))return;"
    r"var h=a.getAttribute('href')||'', abs=/^https?:\/\//i.test(h);"
    "if(!((h.charAt(0)==='/'&&h.charAt(1)!=='/')||abs))return;"
    "e.preventDefault();(window.top||window).location.href=a.href;});})();</script>"
)


def _to_div_html(html: str) -> str:
    """HTML-страница → фрагмент для показа в ``<div>`` (без iframe).

    Фрагмент (без ``<body>``) отдаётся как есть. Полный документ: стили/линки
    из ``<head>`` + содержимое ``<body>`` (включая его ``<script>``).
    """
    if not html or "<body" not in html.lower():
        return html
    html = _wrap_public_page(html)
    lower = html.lower()
    b0 = lower.find("<body")
    if b0 < 0:
        return html
    b0 = html.find(">", b0) + 1
    b1 = lower.rfind("</body>")
    head = html[:b0]
    styles = "".join(re.findall(r"<style[^>]*>.*?</style>", head, re.S | re.I))
    links = "".join(re.findall(r"<link[^>]+>", head, re.I))
    body = html[b0:b1] if b1 > b0 else html[b0:]
    return styles + links + body


def _inject_top_nav(html: str) -> str:
    """Ссылки /... из iframe-страницы открывать в основном окне SPA.

    В iframe (/blog/render/<id>) <a href="/..."> по умолчанию
    грузит SPA внутри iframe; скрипт-перехватчик ведёт переход в основное
    окно (вместе с allow-top-navigation-by-user-activation в sandbox),
    напр. «Попробовать бесплатно» открывает полноэкранный чат /assistent.
    Якоря #... остаются внутри iframe. Только при показе в iframe
    (в обычном окне скрипт ничего не меняет: там ссылки и так работают).
    """
    if not html:
        return html
    lower = html.lower()
    i = lower.find("<head")
    if i >= 0:
        j = html.find(">", i)
        if j > 0:
            return html[: j + 1] + _TOP_NAV_SCRIPT + html[j + 1 :]
    return _TOP_NAV_SCRIPT + html


def _page_url(slug: str) -> str:
    """Публичный адрес страницы — под префиксом модуля (не в корне URL)."""
    return f"/blog/p/{slug.strip('/')}"


async def landing_items(session: AsyncSession, manager: AuthManager, viewer: Viewer) -> list[dict[str, Any]]:
    """HTML-страницы со ``slug``, доступные зрителю (для меню посадочных).

    Возвращает ``[{key, title, path, url, slug, icon}]`` — ``path`` это
    публичный адрес страницы (``/blog/p/<slug>``).
    """
    svc = manager.nav_service(session)
    rows = (
        await session.execute(
            select(NavNode)
            .where(
                NavNode.module == MODULE_NAME,
                NavNode.slug.is_not(None),
                NavNode.is_delete.is_(False),
            )
            .order_by(NavNode.sort_order, NavNode.id)
        )
    ).scalars().all()
    items: list[dict[str, Any]] = []
    for node in rows:
        slug = str(node.slug or "").strip()
        if not slug:
            continue
        try:
            access = await svc.access(node, viewer)
        except Exception:  # noqa: BLE001
            continue
        if not access.can_read:
            continue
        items.append({
            "key": f"landing:{slug}",
            "title": node.name or slug,
            "path": _page_url(slug),
            "slug": slug,
            "nav_id": node.id,
            "icon": node.icon or "file",
            "landing": True,
        })
    return items


async def _find_by_slug(session: AsyncSession, slug: str) -> NavNode | None:
    clean = slug.strip("/")
    node = (
        await session.execute(
            select(NavNode).where(NavNode.slug == clean, NavNode.is_delete.is_(False))
        )
    ).scalar_one_or_none()
    if node is None or node.module != MODULE_NAME:
        return None
    return node


def build_public_router(manager: AuthManager) -> APIRouter:
    """Публичные адреса HTML-страниц.

    Основной адрес — под префиксом модуля: ``/blog/p/<slug>``.
    Старый ``/page/<slug>`` (как на neurocad.ru) отвечает 301-редиректом на новый.
    ``GET /blog/landing`` — публичный список посадочных страниц, доступных
    гостю (для меню в левой панели).
    """
    router = APIRouter(tags=["blog-public"])

    @router.get("/htmlpage/p/{slug:path}", include_in_schema=False)
    async def legacy_htmlpage_page(slug: str) -> Any:
        """Старый адрес /htmlpage/p/<slug> → 301 на /blog/p/<slug>."""
        from fastapi.responses import RedirectResponse

        return RedirectResponse(url=f"/blog/p/{slug.strip('/')}", status_code=301)

    @router.get("/htmlpage/landing", include_in_schema=False)
    async def legacy_htmlpage_landing() -> Any:
        """Старый адрес /htmlpage/landing → 301 на /blog/landing."""
        from fastapi.responses import RedirectResponse

        return RedirectResponse(url="/blog/landing", status_code=301)

    @router.get("/page/{slug:path}", include_in_schema=False)
    async def legacy_page_slug(
        slug: str,
        request: Request,
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ):
        """Старый корневой адрес /page/<slug> → 301 на /blog/p/<slug>."""
        from fastapi.responses import RedirectResponse

        node = await _find_by_slug(session, slug)
        if node is None:
            raise HTTPException(status_code=404, detail="Page not found")
        return RedirectResponse(url=_page_url(slug), status_code=301)

    @router.get("/blog/landing", include_in_schema=False)
    async def landing_list(
        request: Request,
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        """Посадочные страницы, доступные текущему зрителю (гостю — для меню)."""
        mgr: AuthManager = request.app.state.auth
        who = await _viewer(request, session)
        items = await landing_items(session, mgr, who)
        random_start = False
        try:
            from neurocad_dev.catalog.router import random_start_enabled as _rs

            random_start = await _rs(session, mgr)
        except Exception:  # noqa: BLE001
            random_start = False
        # «главная» посадочная (для случайного старта): карточка со slug
        # ``landing``. Если такой нет (удалена) — случайный старт не
        # срабатывает (default_slug = None), а не цепляет первую в списке.
        default_slug = None
        for it in items:
            if it.get("slug") == "landing":
                default_slug = "landing"
                break
        return {
            "items": items,
            "random_start": random_start,
            "default_slug": default_slug,
        }

    @router.get("/blog/landing/{slug:path}", include_in_schema=False)
    async def landing_one(
        slug: str,
        request: Request,
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        """Одна посадочная по slug: карточка blog для рендера в SPA."""
        mgr: AuthManager = request.app.state.auth
        who = await _viewer(request, session)
        node = await _find_by_slug(session, slug)
        if node is None:
            raise HTTPException(status_code=404, detail="Page not found")
        access = await mgr.nav_service(session).access(node, who)
        if not access.can_read:
            raise HTTPException(status_code=403, detail="Нет доступа к карточке")
        row = await _get_page(session, node.id, "index")
        raw_html = (row or {}).get("html") or ""
        if raw_html:
            raw_html = await _apply_card_template(session, node, raw_html)
        return {
            "slug": node.slug,
            "nav_id": node.id,
            "title": node.name or node.slug,
            "url": _page_url(node.slug or ""),
            "render_url": f"/blog/render/{node.id}",
            "html": _to_div_html(raw_html),
        }

    @router.get("/blog/{slug:path}", include_in_schema=False)
    async def blog_short_url(
        slug: str,
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> Any:
        """Короткий адрес статьи /blog/<slug> (напр. /blog/20261216/011129) → 301
        на канонический /blog/p/<slug>."""
        from fastapi.responses import RedirectResponse

        node = await _find_by_slug(session, slug)
        if node is None:
            raise HTTPException(status_code=404, detail="Page not found")
        return RedirectResponse(url=_page_url(slug), status_code=301)

    return router


def build_router(manager: AuthManager) -> APIRouter:
    router = APIRouter(prefix="/blog", tags=["blog"])

    @router.get("/tools")
    async def tool_list() -> dict[str, Any]:
        """Описания инструментов модуля (для клиента чата)."""
        return {"module": MODULE_NAME, "tools": _tool_specs()}

    @router.get("/pages")
    async def list_pages(
        request: Request,
        nav_id: int = Query(..., description="ID карточки"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        await _access(request, session, nav_id)
        rows = await _rows(session, nav_id)
        return {
            "module": MODULE_NAME,
            "nav_id": nav_id,
            "pages": [
                {"id": row.get("id"), "title": row.get("title") or "", "updated_at": row.get("updated_at")}
                for row in rows
            ],
        }

    @router.get("/page")
    async def get_page(
        request: Request,
        nav_id: int = Query(..., description="ID карточки"),
        page_id: str = Query("index", description="id страницы"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        await _access(request, session, nav_id)
        row = await _get_page(session, nav_id, page_id)
        return {
            "module": MODULE_NAME,
            "nav_id": nav_id,
            "id": page_id,
            "title": (row or {}).get("title") or "",
            "html": (row or {}).get("html") or "",
            "exists": row is not None,
            "updated_at": (row or {}).get("updated_at"),
        }

    @router.put("/page")
    async def put_page(
        payload: PageIn,
        request: Request,
        nav_id: int = Query(..., description="ID карточки"),
        page_id: str = Query("index", description="id страницы"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        _, access = await _access(request, session, nav_id)
        if not access.can_write:
            raise HTTPException(status_code=403, detail="Нет права изменять карточку")
        return await _put_page(session, nav_id, page_id, payload.title, payload.html)

    @router.get("/render/{nav_id}", response_class=HTMLResponse)
    async def render_page(
        nav_id: int,
        request: Request,
        page_id: str = Query("index"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> HTMLResponse:
        """Страница как есть (для показа в iframe экрана модуля)."""
        node, _ = await _access(request, session, nav_id)
        row = await _get_page(session, nav_id, page_id)
        html = (row or {}).get("html") or (
            "<!DOCTYPE html><html lang=\"ru\"><head><meta charset=\"utf-8\">"
            "<title>HTML-страница</title></head><body>"
            "<p>Страница ещё не создана. Спросите ассистента в чате: "
            "«создай HTML-страницу …».</p></body></html>"
        )
        if (row or {}).get("html"):
            html = await _apply_card_template(session, node, html)
            html = _wrap_public_page(html)
            html = _inject_top_nav(html)
        # не кешировать iframe-страницу: правки (контент/фон/стили) видны сразу
        return HTMLResponse(html, headers={"Cache-Control": "no-store"})

    @router.get("/cover/{nav_id}.svg", include_in_schema=False)
    async def cover_svg(
        nav_id: int,
        request: Request,
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> Response:
        """SVG-обложка статьи (карточки): детерминированно по slug/id, без текста."""
        node, _ = await _access(request, session, nav_id)
        from neurocad_dev.blog.svg_art import svg_bytes

        seed = (node.slug or "").strip() or f"card-{node.id}"
        svg = svg_bytes(seed, node.name or "", variant="card", with_text=False)
        return Response(svg, media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})

    @router.post("/view")
    async def page_view(
        request: Request,
        nav_id: int = Query(..., description="ID карточки (nav_id)"),
        page_id: str = Query("index"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        """+1 просмотр страницы (счётчик для карточек страничного режима каталога)."""
        await _access(request, session, nav_id)
        views = await _bump_views(session, nav_id, page_id)
        return {"ok": True, "views": views}

    @router.get("/div/{nav_id}", include_in_schema=False)
    async def div_html(
        nav_id: int,
        request: Request,
        page_id: str = Query("index"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        """HTML страницы (JSON) для рендера в ``<div>`` без iframe."""
        node, _ = await _access(request, session, nav_id)
        row = await _get_page(session, nav_id, page_id)
        raw = (row or {}).get("html") or ""
        if raw:
            raw = await _apply_card_template(session, node, raw)
        return {"html": _to_div_html(raw), "title": node.name or ""}

    # ---- инструменты LLM ------------------------------------------------
    # Клиент чата (tool-loop) вызывает POST /blog/tools/call с именем
    # инструмента и его input; права проверяются по карточке из input.nav_id.

    @router.post("/tools/call")
    async def tool_call(
        payload: ToolCallIn,
        request: Request,
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        args = dict(payload.input or {})
        nav_id = int(args.get("nav_id") or payload.nav_id or 0)
        if nav_id <= 0:
            raise HTTPException(status_code=400, detail="nav_id обязателен")
        page_id = str(args.get("page_id") or "index")
        _, access = await _access(request, session, nav_id)

        if payload.name == "html_page_get":
            row = await _get_page(session, nav_id, page_id)
            return {
                "result": {
                    "nav_id": nav_id,
                    "page_id": page_id,
                    "title": (row or {}).get("title") or "",
                    "html": (row or {}).get("html") or "",
                    "exists": row is not None,
                }
            }

        if not access.can_write:
            raise HTTPException(status_code=403, detail="Нет права изменять карточку")

        if payload.name == "html_page_set":
            html = str(args.get("html") or "")
            if not html.strip():
                raise HTTPException(status_code=400, detail="html обязателен")
            title = str(args.get("title") or "")
            if not title:
                # заголовок из <title>…</title>, если модель его не передала
                lower = html.lower()
                start = lower.find("<title>")
                end = lower.find("</title>")
                if start >= 0 and end > start:
                    title = html[start + 7 : end].strip()[:200]
            saved = await _put_page(session, nav_id, page_id, title, html)
            return {"result": {"saved": True, **saved}}

        if payload.name == "html_page_append":
            fragment = str(args.get("html") or "")
            if not fragment.strip():
                raise HTTPException(status_code=400, detail="html обязателен")
            row = await _get_page(session, nav_id, page_id)
            current = (row or {}).get("html") or ""
            title = (row or {}).get("title") or ""
            lower = current.lower()
            i = lower.rfind("</body>")
            html = (current[:i] + fragment + current[i:]) if i >= 0 else current + fragment
            saved = await _put_page(session, nav_id, page_id, title, html)
            return {"result": {"saved": True, **saved}}

        raise HTTPException(status_code=400, detail=f"Неизвестный инструмент: {payload.name}")

    return router
