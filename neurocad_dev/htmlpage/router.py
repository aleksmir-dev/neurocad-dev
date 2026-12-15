# neurocad_dev/htmlpage/router.py

"""``/htmlpage`` — модуль «HTML-страница»: CRUD страницы + инструменты LLM.

Данные живут в таблице элемента-карточки (п.15 ТЗ): ``nc_e<nav_id>_pages``
(строки ``id``, ``title``, ``html``, ``updated_at``). Одна карточка — один
набор страниц; у каждой карточки своя таблица с её ``nav_id`` в префиксе.

Права: читать страницу можно при ``access(can_read)`` на карточку (владелец,
суперадмин, роль на карточке/общий домен), писать — при ``can_write``.

Инструменты LLM (их вызывает чат при ``tool_use`` — см. ``/htmlpage/tools``):
``html_page_get``, ``html_page_set``, ``html_page_append``. Сам редактор в UI
не нужен: страницу создаёт и правит модель по просьбе пользователя в чате.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.elements import ElementTable, ensure_tables, execute_element, select_rows
from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.nav.models import NavNode
from neurocad_dev.back.nav.service import Viewer

__all__ = ["MODULE_NAME", "TITLE", "ICON", "UI_PATH", "PAGES_TABLE", "build_router", "tools"]

MODULE_NAME = "htmlpage"
TITLE = "HTML-страница"
VERSION = "0.1.0"
DESCRIPTION = "Страница, которую создаёт и правит ассистент из чата"
ICON = "code"
UI_PATH = "/htmlpage"

#: таблица страниц элемента: префикс ``nc_e<nav_id>_`` добавляет elements.py
PAGES_TABLE = ElementTable(
    "pages",
    "id TEXT PRIMARY KEY, title TEXT, html TEXT, updated_at TEXT",
)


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
        raise HTTPException(status_code=400, detail="Карточка не относится к модулю «HTML-страница»")
    return node


async def _access(request: Request, session: AsyncSession, nav_id: int) -> tuple[NavNode, Any]:
    manager: AuthManager = request.app.state.auth
    node = await _node(session, nav_id)
    who = await _viewer(request, session)
    access = await manager.nav_service(session).access(node, who)
    if not access.can_read:
        raise HTTPException(status_code=403, detail="Нет доступа к карточке")
    return node, access


async def _rows(session: AsyncSession, nav_id: int) -> list[dict[str, Any]]:
    await ensure_tables(session, nav_id, [PAGES_TABLE])
    return await select_rows(session, nav_id, "pages", order_by="id")


async def _get_page(session: AsyncSession, nav_id: int, page_id: str = "index") -> dict[str, Any] | None:
    rows = await _rows(session, nav_id)
    for row in rows:
        if row.get("id") == page_id:
            return row
    return None


async def _put_page(session: AsyncSession, nav_id: int, page_id: str, title: str, html: str) -> dict[str, Any]:
    await ensure_tables(session, nav_id, [PAGES_TABLE])
    existing = await _get_page(session, nav_id, page_id)
    if existing is None:
        await execute_element(
            session,
            nav_id,
            "pages",
            "INSERT INTO {t} (id, title, html, updated_at) VALUES (:id, :title, :html, :updated)",
            {"id": page_id, "title": title, "html": html, "updated": _now()},
        )
    else:
        await execute_element(
            session,
            nav_id,
            "pages",
            "UPDATE {t} SET title = :title, html = :html, updated_at = :updated WHERE id = :id",
            {"id": page_id, "title": title, "html": html, "updated": _now()},
        )
    return {"id": page_id, "title": title, "html": html, "updated_at": _now()}


def _tool_specs() -> list[dict[str, Any]]:
    """Описания инструментов в формате Anthropic (tools) для передачи в чат."""
    return [
        {
            "name": "html_page_get",
            "description": (
                "Прочитать текущую HTML-страницу карточки модуля «HTML-страница». "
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


def build_router(manager: AuthManager) -> APIRouter:
    router = APIRouter(prefix="/htmlpage", tags=["htmlpage"])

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
        await _access(request, session, nav_id)
        row = await _get_page(session, nav_id, page_id)
        html = (row or {}).get("html") or (
            "<!DOCTYPE html><html lang=\"ru\"><head><meta charset=\"utf-8\">"
            "<title>HTML-страница</title></head><body>"
            "<p>Страница ещё не создана. Спросите ассистента в чате: "
            "«создай HTML-страницу …».</p></body></html>"
        )
        return HTMLResponse(html)

    # ---- инструменты LLM ------------------------------------------------
    # Клиент чата (tool-loop) вызывает POST /htmlpage/tools/call с именем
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
