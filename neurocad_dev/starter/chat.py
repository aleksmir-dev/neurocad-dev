# neurocad_dev/starter/chat.py

"""Встроенный чат DeepSeek: ``/chat/*`` — панель справа и прокси к модели.

Модуль — часть *starter* (``create_app(starter=True)``): без него в каркасе
ничего не подключается. Всё, что нужно панели:

    GET    /chat/config                — модель, есть ли ключ, системная подсказка
    GET    /chat/models                — модели для выбора
    GET    /chat/api/chats             — диалоги текущего пользователя
    POST   /chat/api/chats             — сохранить диалог (upsert)
    GET    /chat/api/chats/{id}        — диалог целиком
    DELETE /chat/api/chats/{id}        — удалить диалог
    POST   /chat/anthropic/{path:path} — прокси к DeepSeek (SSE потоком)

Ключ модели — из настроек: ``llm.api_key`` (шифруется в ``nc_settings``),
``llm.model``, ``llm.base_url``; «Настройки → ИИ» (только администратор).
В браузер ключ не попадает — его подставляет прокси.

История — в ``nc_chats`` (стarter/models.py): ``id`` из клиента, ``user_id``
владелец, ``title`` для списка, ``data`` — JSON ровно в форме клиента.
"""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime
from typing import Any

import httpx
from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import User
from neurocad_dev.back.errors import NotAuthenticated
from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.settings_store import SettingsStore
from neurocad_dev.starter.models import ChatSession
from neurocad_dev.utils.llm import MODELS, upstream_headers

logger = logging.getLogger("neurocad_dev.chat")

__all__ = ["build_chat_router", "normalize_reminder"]

_UPSTREAM_TIMEOUT = httpx.Timeout(connect=15.0, read=300.0, write=120.0, pool=15.0)
_FILES_BETA = "files-api-2025-04-14"

#: допустимые значения языка в «напоминании» (см. _normalize_reminder)
#: «напоминание» (дата, день, место, платформа, язык). Провайдер DeepSeek
#: требует **нативное** имя языка («Русский», «中文»), а клиент с русской
#: локалью шлёт английское ``Russian`` → ``unknown language 'Russian'``.
#: ключ (английское или нативное имя, lower) → нативное имя для провайдера
_REMINDER_LANGUAGES = {
    "english": "English",
    "russian": "Русский",
    "русский": "Русский",
    "chinese": "中文",
    "中文": "中文",
    "spanish": "Español",
    "español": "Español",
    "french": "Français",
    "français": "Français",
    "german": "Deutsch",
    "deutsch": "Deutsch",
    "japanese": "日本語",
    "日本語": "日本語",
    "portuguese": "Português",
    "português": "Português",
}

#: день недели на языке напоминания (провайдер сверяет его с датой)
_WEEKDAYS: dict[str, tuple[str, ...]] = {
    "English": ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"),
    "Русский": ("Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"),
    "中文": ("星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"),
    "Español": ("Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"),
    "Français": ("Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"),
    "Deutsch": ("Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"),
    "日本語": ("月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日", "日曜日"),
    "Português": (
        "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira",
        "Sexta-feira", "Sábado", "Domingo",
    ),
}


def _weekday_in(date: str, language: str) -> str | None:
    """День недели для ISO-даты на нужном языке."""
    names = _WEEKDAYS.get(language)
    if not names:
        return None
    import datetime

    try:
        day = datetime.date.fromisoformat(date)
    except ValueError:
        return None
    return names[day.weekday()]


def _fix_reminder_text(reminder: str) -> str | None:
    """Поправить строку «напоминания» → ``date,weekday,location,platform,lang``.

    Возвращает ``None``, если строка не похожа на напоминание. Язык — нативное
    имя из списка, день недели — на этом же языке (``Friday``/``Пятница``).
    """
    parts = reminder.split(",")
    if len(parts) != 5 or not parts[0][:4].isdigit():
        return None
    date, weekday, location, platform, language = parts
    # Провайдер (DeepSeek /anthropic) принимает только English-имя языка и
    # English-день недели («2026-11-09,Monday,Singapore,Web,English»); иначе
    # → unknown language. Поэтому всегда приводим к English.
    fixed_day = _weekday_in(date, "English") or weekday
    return f"{date},{fixed_day},{location},{platform},English"


def normalize_reminder(payload: dict[str, Any]) -> dict[str, Any]:
    """Привести «напоминание» в запросе к канону, который принимает DeepSeek.

    Клиент (порт assistent-ai) шлёт отдельное сообщение
    ``{"role": "latest_reminder", "content": "2026-12-15,Tuesday,,Web,Russian"}``
    (исторически — строкой после ``\n`` в последнем user-сообщении).
    Провайдер требует **нативное** имя языка («Русский», «中文») и день
    недели на нём же; иначе — ``unknown language 'Russian'``.
    """
    messages = payload.get("messages")
    if not isinstance(messages, list) or not messages:
        return payload
    changed = False
    out: list[Any] = []
    for message in messages:
        if not isinstance(message, dict):
            out.append(message)
            continue
        content = message.get("content")
        if message.get("role") == "latest_reminder" and isinstance(content, str):
            fixed = _fix_reminder_text(content)
            if fixed is not None and fixed != content:
                changed = True
                out.append({**message, "content": fixed})
            else:
                out.append(message)
            continue
        out.append(message)
    # старый формат: напоминание строкой после \n в последнем user-сообщении
    last = out[-1] if out else None
    if isinstance(last, dict) and last.get("role") != "latest_reminder":
        content = last.get("content")
        if isinstance(content, str):
            head, _, reminder = content.rpartition("\n")
            if head:
                fixed = _fix_reminder_text(reminder)
                if fixed is not None and fixed != reminder:
                    changed = True
                    out[-1] = {**last, "content": f"{head}\n{fixed}"}
    if not changed:
        return payload
    return {**payload, "messages": out}


def _sse_text_block(text: str) -> bytes:
    """SSE-события с текстовым блоком для дописывания к ответу модели.

    Отдельный блок с индексом 99 (как в старом assistent-ai.ru): чат
    показывает ссылку на картинку или скачивание презентации.
    """
    return (
        "event: content_block_start\n"
        'data: {"type":"content_block_start","index":99,'
        '"content_block":{"type":"text","text":""}}\n\n'
        "event: content_block_delta\n"
        'data: {"type":"content_block_delta","index":99,'
        '"delta":{"type":"text_delta","text":'
        + json.dumps("\n\n" + text, ensure_ascii=False)
        + "}}\n\n"
        "event: content_block_stop\n"
        'data: {"type":"content_block_stop","index":99}\n\n'
    ).encode("utf-8")


def _parse_usage(buf: bytes) -> dict[str, Any] | None:
    """Достать usage из SSE-потока ответа модели (последнее событие с usage)."""
    import re as _re

    found: dict[str, Any] = {}
    for line in buf.split(b"\n"):
        text = line.decode("utf-8", "ignore").strip()
        if not text.startswith("data:"):
            continue
        data = text[5:].strip()
        if not data or data == "[DONE]":
            continue
        try:
            ev = json.loads(data)
        except ValueError:
            continue
        if isinstance(ev, dict):
            # usage бывает и на верхнем уровне (message_delta), и внутри
            # message (message_start) — берём оба, мержим (input из старта,
            # итоговый output из дельты)
            u = ev.get("usage")
            if not isinstance(u, dict) and isinstance(ev.get("message"), dict):
                u = ev["message"].get("usage")
            if isinstance(u, dict):
                merged = dict(found)
                merged.update(u)
                found = merged
    if not found:
        return None
    # Токены «думанья» (thinking/reasoning) — разбивка внутри output_tokens:
    # DeepSeek — output_tokens_details.thinking_tokens, OpenAI — ...reasoning_tokens.
    details = found.get("output_tokens_details") if isinstance(found.get("output_tokens_details"), dict) else {}
    thinking_tokens = int(
        details.get("thinking_tokens")
        or details.get("reasoning_tokens")
        or found.get("thinking_tokens")
        or found.get("reasoning_tokens")
        or 0
    )
    return {
        "input_tokens": int(found.get("input_tokens") or 0),
        "output_tokens": int(found.get("output_tokens") or 0),
        "thinking_tokens": thinking_tokens,
        "cache_read_tokens": int(found.get("cache_read_input_tokens") or 0),
        "cache_write_tokens": int(found.get("cache_creation_input_tokens") or 0),
        "model": str(found.get("model") or ""),
    }


def build_chat_router(manager: AuthManager) -> APIRouter:
    router = APIRouter(prefix="/api/chat", tags=["chat"])

    def _error(status: int, message: str, code: str = "chat_error") -> JSONResponse:
        return JSONResponse(status_code=status, content={"detail": message, "code": code})

    async def session_dep(request: Request):
        gen = manager.get_session().__aiter__()
        session: AsyncSession = await gen.__anext__()
        try:
            yield session
        finally:
            await gen.aclose()

    async def _user(request: Request, session: AsyncSession) -> User:
        user = await manager.resolve_user(session, request)
        if user is None:
            raise NotAuthenticated("Требуется вход в систему", code="chat_login_required")
        return user

    @router.get("/config")
    async def config(
        request: Request,
        session: AsyncSession = Depends(session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        """Что показать панели: модель, есть ли ключ, системная подсказка."""
        user = await manager.resolve_user(session, request)
        # снимок полей пользователя до вызовов, которые могут сделать commit
        # (expire ORM-объекта → ленивая загрузка вне greenlet → MissingGreenlet)
        _u = (
            {"id": int(user.id), "username": user.username, "role": user.role}
            if user is not None
            else {"id": 0, "username": "guest", "role": "guest"}
        )
        llm = await manager.resolve_llm(session, user_id=_u["id"])
        store = SettingsStore(session, manager.settings)
        prompt = str(await store.get("llm.system_prompt") or "").strip()
        return {
            "module": "chat",
            "title": "Чат поддержки",
            "version": "0.1.0",
            "llm": llm.describe(),
            "models": list(MODELS),
            "system_prompt": prompt,
            "user": _u,
        }

    @router.get("/models")
    async def models() -> dict[str, Any]:
        return {"data": [{"id": item["id"]} for item in MODELS]}

    # ---- база знаний (инфо-панель «Чат») -----------------------------

    @router.get("/knowledge")
    async def knowledge_stats(
        request: Request,
        session: AsyncSession = Depends(session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        """Сводка БЗ экземпляра: источники, чанки, объём, последняя сборка."""
        from neurocad_dev.back.auth.providers import get_registry  # noqa: F401
        from neurocad_dev.back.knowledge import stats as knowledge_stats_fn

        user = await manager.resolve_user(session, request)
        if user is None or user.role != "admin":
            return _error(403, "Только администратор")
        nav_id = await manager.request_nav_id(session, request)
        data = await knowledge_stats_fn(session, manager, nav_id)
        return data

    @router.get("/knowledge/search")
    async def knowledge_search(
        request: Request,
        q: str = "",
        limit: int = 8,
        session: AsyncSession = Depends(session_dep),  # noqa: B008
    ) -> dict[str, Any]:
        """Поиск по базе знаний (для отладки/инфо-панели, только админ)."""
        from neurocad_dev.back.knowledge import search as knowledge_search_fn

        user = await manager.resolve_user(session, request)
        if user is None or user.role != "admin":
            return _error(403, "Только администратор")
        nav_id = await manager.request_nav_id(session, request)
        chunks = await knowledge_search_fn(session, nav_id, q, limit)
        return {
            "query": q,
            "chunks": [
                {"source": c.source, "key": c.key, "title": c.title, "text": c.text, "score": c.score}
                for c in chunks
            ],
        }

    # ---- история диалогов ------------------------------------------------

    @router.get("/chats")
    async def list_chats(
        request: Request,
        deleted: int = 0,
        session: AsyncSession = Depends(session_dep),  # noqa: B008
    ) -> list[dict[str, Any]]:
        """Чаты пользователя: ``deleted=0`` — живые (по умолчанию), ``deleted=1`` — удалённые."""
        user = await manager.resolve_user(session, request)
        if user is None:
            return []  # у гостя истории нет — пустой список, не ошибка
        rows = (
            (
                await session.execute(
                    select(ChatSession)
                    .where(ChatSession.user_id == user.id, ChatSession.is_deleted.is_(bool(deleted)))
                    .order_by(ChatSession.updated_at_ms.desc())
                )
            )
            .scalars()
            .all()
        )
        out = []
        for row in rows:
            item: dict[str, Any] = {
                "id": row.id,
                "title": row.title,
                "createdAt": row.created_at_ms,
                "updatedAt": row.updated_at_ms,
            }
            try:
                data = json.loads(row.data or "{}")
                if isinstance(data, dict) and data.get("agent"):
                    item["agent"] = str(data.get("agent"))
            except (TypeError, ValueError):
                pass
            out.append(item)
        return out

    @router.post("/chats")
    async def save_chat(
        request: Request,
        session: AsyncSession = Depends(session_dep),  # noqa: B008
    ) -> Any:
        user = await manager.resolve_user(session, request)
        if user is None:
            return {"status": "ok", "stored": False}  # гостю историю не сохраняем
        payload = await request.json()
        chat_id = str(payload.get("id") or "").strip()
        if not chat_id or len(chat_id) > 64:
            return _error(400, "Некорректный id чата")
        now_ms = int(datetime.now(UTC).timestamp() * 1000)
        row = await session.get(ChatSession, chat_id)
        if row is not None and row.user_id != user.id:
            return _error(403, "Чужой чат")
        if row is None:
            row = ChatSession(id=chat_id, user_id=user.id, created_at_ms=now_ms)
            session.add(row)
        row.title = str(payload.get("title") or "")[:255]
        row.created_at_ms = int(payload.get("createdAt") or row.created_at_ms or now_ms)
        row.updated_at_ms = int(payload.get("updatedAt") or now_ms)
        row.data = json.dumps(payload, ensure_ascii=False)
        row.is_deleted = False
        await session.commit()
        return {"status": "ok"}

    @router.get("/chats/{chat_id}")
    async def get_chat(
        chat_id: str,
        request: Request,
        session: AsyncSession = Depends(session_dep),  # noqa: B008
    ) -> Any:
        user = await _user(request, session)
        row = await session.get(ChatSession, chat_id)
        if row is None or row.user_id != user.id or row.is_deleted:
            return _error(404, "Чат не найден", "chat_not_found")
        try:
            return json.loads(row.data)
        except json.JSONDecodeError:
            return _error(500, "Чат повреждён", "chat_corrupted")

    @router.delete("/chats/{chat_id}")
    async def delete_chat(
        chat_id: str,
        request: Request,
        session: AsyncSession = Depends(session_dep),  # noqa: B008
    ) -> dict[str, str]:
        """Мягкое удаление: чат помечается ``is_deleted`` и виден в списке удалённых."""
        user = await _user(request, session)
        row = await session.get(ChatSession, chat_id)
        if row is not None and row.user_id == user.id:
            row.is_deleted = True
            row.updated_at_ms = int(datetime.now(UTC).timestamp() * 1000)
        await session.commit()
        return {"status": "ok"}

    @router.post("/chats/{chat_id}/restore")
    async def restore_chat(
        chat_id: str,
        request: Request,
        session: AsyncSession = Depends(session_dep),  # noqa: B008
    ) -> Any:
        """Восстановить удалённый чат из списка удалённых."""
        user = await _user(request, session)
        row = await session.get(ChatSession, chat_id)
        if row is None or row.user_id != user.id:
            return _error(404, "Чат не найден", "chat_not_found")
        row.is_deleted = False
        row.updated_at_ms = int(datetime.now(UTC).timestamp() * 1000)
        await session.commit()
        return {
            "status": "ok",
            "id": row.id,
            "title": row.title,
            "createdAt": row.created_at_ms,
            "updatedAt": row.updated_at_ms,
        }

    # ---- прокси к модели -------------------------------------------------

    @router.get("/anthropic/{path:path}", operation_id="chat_anthropic_get")
    @router.post("/anthropic/{path:path}", operation_id="chat_anthropic_post")
    @router.options("/anthropic/{path:path}", include_in_schema=False)
    async def anthropic_proxy(
        path: str,
        request: Request,
        session: AsyncSession = Depends(session_dep),  # noqa: B008
    ) -> Any:
        """Прокси к DeepSeek с ключом из настроек; тело SSE — как есть, потоком."""
        if request.method == "OPTIONS":
            return JSONResponse({"status": "ok"})

        # ключ модели — по текущему пользователю (если он выбрал свой ключ в
        # модуле «LLM» — используется ЕГО ключ/провайдер; иначе — системный)
        _cur_user = await manager.resolve_user(session, request)
        _cur_uid = 0
        if _cur_user is not None:
            try:
                _cur_uid = int(getattr(_cur_user, "id", 0) or 0)
            except Exception:  # noqa: BLE001
                _cur_uid = 0
        llm = await manager.resolve_llm(session, user_id=_cur_uid)
        if not llm.configured:
            return _error(
                402,
                "Ключ модели не настроен: Настройки → ИИ (только администратор).",
                "llm_key_missing",
            )

        # Точка расширения: провайдер LLM из внешнего модуля (контракт «llm_provider»).
        # Модуль LLM может сам обслужить запрос (напр. OpenAI: Anthropic→Chat
        # Completions + обратный стрим) и вернуть Response; None — дефолтный путь
        # (DeepSeek-совместимый /anthropic/...).
        try:
            from neurocad_dev.core import contracts as _contracts

            if _contracts.has("llm_provider"):
                _provider_res = await _contracts.resolve(
                    "llm_provider",
                    request=request,
                    session=session,
                    llm=llm,
                    path=path,
                    manager=manager,
                    chat_user=_cur_user,
                    user_id=_cur_uid,
                )
                if _provider_res is not None:
                    return _provider_res
        except Exception as _exc:  # noqa: BLE001 — модуль-провайдер не должен ломать чат
            logger.warning("chat llm_provider contract failed: %s", _exc)

        beta = _FILES_BETA if "/files" in path else request.headers.get("anthropic-beta")
        client = httpx.AsyncClient(timeout=_UPSTREAM_TIMEOUT)

        if "/files" in path and request.method == "POST":
            form = await request.form()
            files: dict[str, Any] = {}
            data: dict[str, Any] = {}
            for key, value in form.items():
                if hasattr(value, "filename") and hasattr(value, "read"):
                    files[key] = (value.filename, await value.read(), value.content_type)
                else:
                    data[key] = value
            headers = upstream_headers(llm, beta=beta, accept=request.headers.get("accept", "text/event-stream"))
            headers.pop("Content-Type", None)
            async with client:
                try:
                    upstream = await client.post(llm.anthropic(path), headers=headers, files=files or None, data=data or None)
                except httpx.HTTPError as exc:
                    return _error(502, f"Модель недоступна: {exc}", "llm_unreachable")
            return Response(
                content=upstream.content,
                status_code=upstream.status_code,
                media_type=upstream.headers.get("content-type", "application/json"),
            )

        body = await request.body()
        is_message = path.endswith("/messages") and request.method == "POST"
        parsed_body: dict = {}
        if path.endswith("/messages") and body:
            try:
                parsed_body = json.loads(body)
            except json.JSONDecodeError:
                return _error(400, "Некорректный JSON")
            if isinstance(parsed_body, dict):
                parsed_body["model"] = llm.model
                parsed_body = normalize_reminder(parsed_body)
                # «Думать» (thinking) — как прислал фронт (кнопка «Думать»);
                # если поле не передано — не навязываем.
                _th = parsed_body.get("thinking")
                if not isinstance(_th, dict) or _th.get("type") not in ("enabled", "disabled"):
                    parsed_body.pop("thinking", None)
                # Поиск (deepseek_web_search / deepseek_read_url) — оставляем как
                # прислал фронт (кнопка «Поиск»): DeepSeek поддерживает эти tools.
                body = json.dumps(parsed_body, ensure_ascii=False).encode("utf-8")

        # Хуки чата (проект): проверка лимитов/тарифа перед вызовом модели.
        # Хук возвращает dict {"status": int, "body": dict} — это ответ
        # клиенту (например 402/403), модель не вызывается.
        chat_user = await manager.resolve_user(session, request) if is_message else None
        if is_message and chat_user is not None:
            for hook in (getattr(manager, "chat_hooks", {}) or {}).get("before_message", []):
                try:
                    verdict = await hook(session, chat_user, path, parsed_body if isinstance(parsed_body, dict) else {})
                except Exception as exc:  # noqa: BLE001 — хук не должен ломать чат
                    logger.warning("chat before_message hook failed: %s", exc)
                    continue
                if isinstance(verdict, dict):
                    return JSONResponse(status_code=int(verdict.get("status") or 403),
                                        content=verdict.get("body") or {"detail": "Лимит исчерпан"})
                if verdict is False:
                    return _error(403, "Запрос отклонён")
            # хуки могли поправить тело (например, дописать подсказку в system)
            if isinstance(parsed_body, dict):
                body = json.dumps(parsed_body, ensure_ascii=False).encode("utf-8")

        # База знаний: чат-поддержка получает ВСЮ базу знаний экземпляра (а не
        # только текущий модуль) — блок дописывается в system (стабильный
        # префикс запроса → кэшируется моделью, это дешевле).
        knowledge_rebuilt = False
        if is_message and isinstance(parsed_body, dict):
            try:
                from neurocad_dev.back.knowledge import (
                    append_knowledge_to_system,
                    context_block_ex,
                )

                nav_id = await manager.request_nav_id(session, request)
                # текст последнего вопроса пользователя — для релевантной выборки
                # чанков из БЗ (когда база не влезает в контекст целиком)
                q = ""
                try:
                    msgs = parsed_body.get("messages") or []
                    for m in reversed(msgs):
                        if isinstance(m, dict) and m.get("role") == "user":
                            c = m.get("content")
                            q = c if isinstance(c, str) else " ".join(
                                str(x.get("text") or "") for x in c if isinstance(x, dict)
                            ) if isinstance(c, list) else str(c or "")
                            break
                except Exception:  # noqa: BLE001
                    q = ""
                block, knowledge_rebuilt = await context_block_ex(session, manager, nav_id, query=q[:500])
                if append_knowledge_to_system(parsed_body, block):
                    body = json.dumps(parsed_body, ensure_ascii=False).encode("utf-8")
            except Exception as exc:  # noqa: BLE001 — БЗ не должна ломать чат
                logger.warning("chat knowledge inject failed: %s", exc)

        headers = upstream_headers(llm, beta=beta, accept=request.headers.get("accept", "text/event-stream"))
        try:
            upstream = await client.send(
                client.build_request(request.method, llm.anthropic(path), headers=headers, content=body),
                stream=True,
            )
        except httpx.HTTPError as exc:
            await client.aclose()
            return _error(502, f"Модель недоступна: {exc}", "llm_unreachable")

        if upstream.status_code >= 400:
            raw = await upstream.aread()
            await upstream.aclose()
            await client.aclose()
            # Понятная ошибка провайдера: не подменяем ключ на системный!
            # Если у пользователя выбран свой ключ (напр. OpenAI) — сообщаем
            # РЕАЛЬНУЮ ошибку его провайдера (статус + краткий текст).
            try:
                _txt = raw.decode("utf-8", "replace")[:400]
            except Exception:  # noqa: BLE001
                _txt = ""
            _msg = f"Провайдер модели ответил {upstream.status_code}"
            if _txt:
                _msg += f": {_txt}"
            _msg += f" (модель {llm.model}, {llm.base_url})"
            return _error(upstream.status_code, _msg, "provider_error")

        async def passthrough():
            buf = bytearray()  # копим для разбора usage (не больше лимита)
            extra_sent = False  # блок хуков уже отдан (перед message_stop)
            async def run_extra_hooks() -> bytes:
                """after_stream: хуки возвращают текст для дописывания в ответ."""
                if not is_message:
                    return b""
                text = ""
                for hook in (getattr(manager, "chat_hooks", {}) or {}).get("after_stream", []):
                    try:
                        add = await hook(session, chat_user, path, parsed_body if isinstance(parsed_body, dict) else {})
                    except Exception as exc:  # noqa: BLE001 — хук не должен ломать чат
                        logger.warning("chat after_stream hook failed: %s", exc)
                        continue
                    if isinstance(add, str) and add:
                        text += add
                return _sse_text_block(text) if text else b""

            try:
                async for chunk in upstream.aiter_raw():
                    # Блок хуков (картинка/презентация) — ПЕРЕД message_stop:
                    # после него чат уже закрывает сообщение и хвост не читает.
                    if is_message and not extra_sent and b"message_stop" in chunk:
                        extra_sent = True
                        extra = await run_extra_hooks()
                        if extra:
                            yield extra
                    if is_message and len(buf) < 2_000_000:
                        buf.extend(chunk)
                    yield chunk
                if is_message and not extra_sent:
                    extra = await run_extra_hooks()
                    if extra:
                        yield extra
            finally:
                await upstream.aclose()
                await client.aclose()
                # after_usage: учёт токенов ответа модели (usage из SSE)
                if is_message and buf:
                    usage = _parse_usage(bytes(buf))
                    if usage:
                        hooks = (getattr(manager, "chat_hooks", {}) or {}).get("after_usage", [])
                        for hook in hooks:
                            try:
                                await hook(session, chat_user, usage)
                            except Exception as exc:  # noqa: BLE001
                                logger.warning("chat after_usage hook failed: %s", exc)

        resp_headers = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
        if knowledge_rebuilt:
            resp_headers["X-Knowledge-Indexing"] = "1"
        return StreamingResponse(
            passthrough(),
            status_code=upstream.status_code,
            media_type=upstream.headers.get("content-type", "text/event-stream"),
            headers=resp_headers,
        )

    return router
