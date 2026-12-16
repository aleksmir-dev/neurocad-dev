# neurocad_dev/htmltemplate/router.py

"""``/htmltemplate`` — модуль «Шаблон HTML»: базовый каркас страниц.

Каркас — это полный HTML-документ с местом под содержимое
(``<main data-slot="content">…</main>`` или ``<!-- content -->``) и
отдельным CSS. Страница модуля «HTML-страница» (``htmlpage``) может
использовать шаблон: содержимое страницы подставляется в слот, а CSS
шаблона добавляется в ``<head>``. Так статьи и другие страницы получают
общий вид (шапка, отступы, типографика), а контент правится отдельно.

Данные — одна таблица модуля ``nc_htmltemplate_templates`` с колонкой
``nav_id`` (экземпляр — строка): ``(nav_id, id, title, html, css, updated_at)``.

Права: как у ``htmlpage`` — ``access(can_read)`` на карточку читает,
``can_write`` — пишет. Инструменты LLM (вызывает чат при ``tool_use``):
``html_template_get``, ``html_template_set``.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.nav.models import NavNode
from neurocad_dev.back.nav.service import Viewer

__all__ = [
    "MODULE_NAME",
    "TITLE",
    "ICON",
    "UI_PATH",
    "MENU",
    "TEMPLATES_TABLE",
    "ensure_templates_table",
    "build_router",
    "tools",
    "apply_template",
]

MODULE_NAME = "htmltemplate"
TITLE = "Шаблон HTML"
VERSION = "0.1.0"
DESCRIPTION = "Базовый HTML-каркас страниц: шапка, типографика и слот для содержимого"
ICON = "layout"
UI_PATH = "/htmltemplate"

#: Меню экземпляра: назад в Навигатор своего webapp.
MENU: list[dict[str, object]] = [
    {"key": "navigator", "title": "Навигатор", "path": "/", "icon": "grid", "end": True},
]

#: таблица шаблонов модуля: экземпляр — колонкой nav_id
TEMPLATES_TABLE = "nc_htmltemplate_templates"

#: слот, куда подставляется содержимое страницы
CONTENT_SLOT = '<main data-slot="content"></main>'
_CONTENT_MARKERS = (
    '<main data-slot="content"></main>',
    '<main data-slot="content">',
    'data-slot="content"',
    "<!-- content -->",
)


def _now() -> str:
    return datetime.now(UTC).isoformat()


class TemplateIn(BaseModel):
    title: str = Field(default="", max_length=200)
    html: str = ""
    css: str = ""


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
        raise HTTPException(status_code=400, detail="Карточка не относится к модулю «Шаблон HTML»")
    return node


async def _access(request: Request, session: AsyncSession, nav_id: int) -> tuple[NavNode, Any]:
    manager: AuthManager = request.app.state.auth
    node = await _node(session, nav_id)
    who = await _viewer(request, session)
    access = await manager.nav_service(session).access(node, who)
    if not access.can_read:
        raise HTTPException(status_code=403, detail="Нет доступа к карточке")
    return node, access


async def ensure_templates_table(session: AsyncSession) -> None:
    """Создать таблицу шаблонов, если её ещё нет (идемпотентно)."""
    await session.execute(
        text(
            f"CREATE TABLE IF NOT EXISTS {TEMPLATES_TABLE} ("
            "nav_id INTEGER NOT NULL, "
            "id TEXT NOT NULL, "
            "title TEXT, "
            "html TEXT, "
            "css TEXT, "
            "updated_at TEXT, "
            "PRIMARY KEY (nav_id, id))"
        )
    )
    await session.commit()


async def _get_template(session: AsyncSession, nav_id: int, template_id: str = "index") -> dict[str, Any] | None:
    await ensure_templates_table(session)
    result = await session.execute(
        text(
            f"SELECT nav_id, id, title, html, css, updated_at FROM {TEMPLATES_TABLE} "
            "WHERE nav_id = :nav AND id = :id"
        ),
        {"nav": nav_id, "id": template_id},
    )
    row = result.mappings().first()
    return dict(row) if row else None


async def _put_template(
    session: AsyncSession, nav_id: int, template_id: str, title: str, html: str, css: str
) -> dict[str, Any]:
    await ensure_templates_table(session)
    existing = await _get_template(session, nav_id, template_id)
    now = _now()
    if existing is None:
        await session.execute(
            text(
                f"INSERT INTO {TEMPLATES_TABLE} (nav_id, id, title, html, css, updated_at) "
                "VALUES (:nav, :id, :title, :html, :css, :updated)"
            ),
            {"nav": nav_id, "id": template_id, "title": title, "html": html, "css": css, "updated": now},
        )
    else:
        await session.execute(
            text(
                f"UPDATE {TEMPLATES_TABLE} SET title = :title, html = :html, css = :css, updated_at = :updated "
                "WHERE nav_id = :nav AND id = :id"
            ),
            {"nav": nav_id, "id": template_id, "title": title, "html": html, "css": css, "updated": now},
        )
    await session.commit()
    return {"id": template_id, "title": title, "html": html, "css": css, "updated_at": now}


def apply_template(template_html: str, content_html: str, template_css: str = "") -> str:
    """Собрать полный документ: содержимое подставляется в слот ``content``.

    Если в шаблоне есть ``data-slot="content"`` (``<main ...>…</main>`` или
    одиночный тег-маркер), его содержимое заменяется на ``content_html``.
    Если слота нет — содержимое добавляется перед ``</body>`` (или в конец).
    CSS шаблона вставляется в ``<head>`` (``<style>``) после ``<head>``.
    """
    doc = template_html or ""
    if content_html:
        if CONTENT_SLOT in doc:
            doc = doc.replace(CONTENT_SLOT, CONTENT_SLOT.replace("></main>", f">{content_html}</main>"), 1)
        elif '<main data-slot="content">' in doc:
            # <main data-slot="content">…</main> — заменить внутренности
            start = doc.find('<main data-slot="content">')
            open_end = doc.find(">", start) + 1
            close = doc.find("</main>", open_end)
            if close >= 0:
                doc = doc[:open_end] + content_html + doc[close:]
        elif "<!-- content -->" in doc:
            doc = doc.replace("<!-- content -->", content_html, 1)
        else:
            i = doc.lower().rfind("</body>")
            doc = (doc[:i] + content_html + doc[i:]) if i >= 0 else doc + content_html
    if template_css:
        style = f"<style>{template_css}</style>"
        i = doc.lower().find("</head>")
        doc = (doc[:i] + style + doc[i:]) if i >= 0 else style + doc
    return doc


def _tool_specs() -> list[dict[str, Any]]:
    """Инструменты LLM в формате Anthropic (tools) для передачи в чат."""
    return [
        {
            "name": "html_template_get",
            "description": (
                "Прочитать шаблон HTML карточки модуля «Шаблон HTML». "
                "Возвращает title, html (каркас со слотом content) и css."
            ),
            "input_schema": {
                "type": "object",
                "properties": {
                    "nav_id": {"type": "integer", "description": "ID карточки (nav_id)"},
                    "template_id": {"type": "string", "description": "id шаблона, по умолчанию 'index'"},
                },
                "required": ["nav_id"],
            },
        },
        {
            "name": "html_template_set",
            "description": (
                "Создать или заменить шаблон HTML карточки: html — полный каркас страницы "
                "(со слотом <main data-slot=\"content\"></main>), css — стили каркаса."
            ),
            "input_schema": {
                "type": "object",
                "properties": {
                    "nav_id": {"type": "integer", "description": "ID карточки (nav_id)"},
                    "template_id": {"type": "string", "description": "id шаблона, по умолчанию 'index'"},
                    "title": {"type": "string", "description": "Название шаблона"},
                    "html": {"type": "string", "description": "HTML-каркас со слотом content"},
                    "css": {"type": "string", "description": "CSS шаблона"},
                },
                "required": ["nav_id", "html"],
            },
        },
    ]


def tools() -> list[dict[str, Any]]:
    """Публичный список инструментов модуля для чата."""
    return _tool_specs()


def build_router(manager: AuthManager) -> APIRouter:
    router = APIRouter(prefix="/htmltemplate", tags=["htmltemplate"])

    @router.get("/tools")
    async def tool_list() -> dict[str, Any]:
        return {"module": MODULE_NAME, "tools": _tool_specs()}

    @router.get("/template")
    async def get_template(
        request: Request,
        nav_id: int = Query(...),
        template_id: str = Query("index"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        await _access(request, session, nav_id)
        row = await _get_template(session, nav_id, template_id)
        return {
            "nav_id": nav_id,
            "template_id": template_id,
            "title": (row or {}).get("title") or "",
            "html": (row or {}).get("html") or "",
            "css": (row or {}).get("css") or "",
            "updated_at": (row or {}).get("updated_at"),
        }

    @router.put("/template")
    async def put_template(
        request: Request,
        payload: TemplateIn,
        nav_id: int = Query(...),
        template_id: str = Query("index"),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        _, access = await _access(request, session, nav_id)
        if not access.can_write:
            raise HTTPException(status_code=403, detail="Нет права изменять карточку")
        return await _put_template(session, nav_id, template_id, payload.title, payload.html, payload.css)

    @router.get("/render/{nav_id}", response_class=HTMLResponse)
    async def render_template(
        request: Request,
        nav_id: int,
        template_id: str = Query("index"),
        content_nav_id: int | None = Query(None),
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> HTMLResponse:
        """Шаблон (с подставленным содержимым HTML-страницы, если задана)."""
        await _access(request, session, nav_id)
        row = await _get_template(session, nav_id, template_id)
        if not row or not (row.get("html") or "").strip():
            raise HTTPException(status_code=404, detail="Шаблон ещё не создан")
        content = ""
        if content_nav_id:
            from neurocad_dev.htmlpage.router import _access as page_access
            from neurocad_dev.htmlpage.router import _get_page

            await page_access(request, session, content_nav_id)
            page = await _get_page(session, content_nav_id, "index")
            content = (page or {}).get("html") or ""
        return HTMLResponse(apply_template(row.get("html") or "", content, row.get("css") or ""))

    @router.post("/tools/call")
    async def tool_call(
        request: Request,
        payload: dict[str, Any],
        session: AsyncSession = Depends(_session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        args = dict(payload.get("input") or {})
        nav_id = int(args.get("nav_id") or payload.get("nav_id") or 0)
        if nav_id <= 0:
            raise HTTPException(status_code=400, detail="nav_id обязателен")
        template_id = str(args.get("template_id") or "index")
        _, access = await _access(request, session, nav_id)
        name = str(payload.get("name") or "")

        if name == "html_template_get":
            row = await _get_template(session, nav_id, template_id)
            return {
                "result": {
                    "nav_id": nav_id,
                    "template_id": template_id,
                    "title": (row or {}).get("title") or "",
                    "html": (row or {}).get("html") or "",
                    "css": (row or {}).get("css") or "",
                    "exists": row is not None,
                }
            }
        if not access.can_write:
            raise HTTPException(status_code=403, detail="Нет права изменять карточку")
        if name == "html_template_set":
            html = str(args.get("html") or "")
            if not html.strip():
                raise HTTPException(status_code=400, detail="html обязателен")
            title = str(args.get("title") or "")
            css = str(args.get("css") or "")
            saved = await _put_template(session, nav_id, template_id, title, html, css)
            return {"result": {"saved": True, **saved}}
        raise HTTPException(status_code=400, detail=f"Неизвестный инструмент: {name}")

    return router
