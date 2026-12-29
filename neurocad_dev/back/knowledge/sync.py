# neurocad_dev/back/knowledge/sync.py
#
# Синхронизация базы знаний: сравнить версии источников с сохранёнными и
# пересобрать только изменившиеся. Сборка — по смене версии (новый релиз
# модуля, правка статьи, изменения приложения), НЕ при каждом запросе.
#
# Публичные операции (для модулей и чата):
#
#   ensure_fresh(session, manager, nav_id=0)   — лёгкая проверка версий + сборка изменившихся
#   rebuild(session, manager, nav_id=0)        — пересобрать всё принудительно
#   search(session, nav_id, query, limit)      — поиск чанков (FTS bm25)
#   all_chunks(session, nav_id)                — все чанки экземпляра
#   context_block(session, manager, nav_id)    — текст «база знаний» для system-промпта чата
#   stats(session, nav_id, manager)            — сводка для инфо-панели «Чат»
#   schedule_sync(manager)                     — фоновая проверка после старта

from __future__ import annotations

import asyncio
import logging
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from .provider import ChunkOut, get_provider
from .sources import collect_all

__all__ = [
    "ensure_fresh",
    "rebuild",
    "search",
    "all_chunks",
    "context_block",
    "context_block_ex",
    "stats",
    "schedule_sync",
    "MAX_CONTEXT_CHARS",
]

logger = logging.getLogger("neurocad_dev.knowledge")


#: сколько знаков базы знаний подаём в контекст чата (DeepSeek выдерживает
#: большой контекст; «лучше больше чанков» — но с потолком, чтобы не упереться)
MAX_CONTEXT_CHARS = 150_000

_MARKER = "БАЗА ЗНАНИЙ ПРИЛОЖЕНИЯ"


async def _stored_versions(session: AsyncSession, nav_id: int) -> dict[str, str]:
    provider = get_provider()
    rows = await provider.sources(session, nav_id)
    return {r["source"]: r["version"] for r in rows}


async def ensure_fresh(
    session: AsyncSession, manager: Any, nav_id: int = 0, *, force: bool = False
) -> dict[str, Any]:
    """Синхронизировать БЗ с источниками: пересобрать только изменившиеся.

    Дешёвая проверка: собрать версии источников (метаданные модулей, статьи,
    настройки приложения) и сравнить с сохранёнными в nc_knowledge_sources.
    Если версия не изменилась — источник не трогаем (collect_all дешёвый:
    хеши текстов/версии).

    ``force=True`` — оставлено для совместимости (проверяем всегда).
    Новую статью в БЗ сразу подтягивает вызывающий код (writer/terms после
    создания статьи) + ChatDock перед ответом — троттлинга нет.
    """
    provider = get_provider()
    await provider.ensure(session)
    stored = await _stored_versions(session, nav_id)
    snapshots = await collect_all(session, manager, nav_id)
    seen: set[str] = set()
    rebuilt: list[str] = []
    total_chunks = 0
    for source, snap in snapshots:
        seen.add(source)
        total_chunks += len(snap.chunks)
        if stored.get(source) == snap.version:
            continue
        try:
            n = await provider.sync_source(session, nav_id, source, snap.version, snap.chunks)
            rebuilt.append(f"{source}({n})")
        except Exception as exc:  # noqa: BLE001
            logger.warning("knowledge sync %s failed: %s", source, exc)
    # источники, которых больше нет (модуль удалён) — чистим
    for source in list(stored):
        if source not in seen:
            try:
                await provider.delete_source(session, nav_id, source)
                rebuilt.append(f"-{source}")
            except Exception as exc:  # noqa: BLE001
                logger.warning("knowledge delete %s failed: %s", source, exc)
    return {"rebuilt": rebuilt, "chunks": total_chunks, "checked": True}


async def rebuild(session: AsyncSession, manager: Any, nav_id: int = 0) -> dict[str, Any]:
    """Пересобрать базу знаний целиком (все источники)."""
    provider = get_provider()
    await provider.ensure(session)
    stored = await _stored_versions(session, nav_id)
    snapshots = await collect_all(session, manager, nav_id)
    seen: set[str] = set()
    rebuilt: list[str] = []
    for source, snap in snapshots:
        seen.add(source)
        n = await provider.sync_source(session, nav_id, source, snap.version, snap.chunks)
        rebuilt.append(f"{source}({n})")
    for source in list(stored):
        if source not in seen:
            await provider.delete_source(session, nav_id, source)
            rebuilt.append(f"-{source}")
    return {"rebuilt": rebuilt}


async def search(
    session: AsyncSession, nav_id: int, query: str, limit: int = 8
) -> list[ChunkOut]:
    """Поиск по базе знаний экземпляра."""
    return await get_provider().search(session, nav_id, query, limit)


async def all_chunks(session: AsyncSession, nav_id: int) -> list[ChunkOut]:
    """Все чанки базы знаний экземпляра (чат владеет всей информацией сразу)."""
    return await get_provider().all_chunks(session, nav_id)


def _chunk_sort_key(c: ChunkOut, order: dict[str, int], rank: dict[tuple[str, str], int]) -> tuple[int, int, str, int]:
    """Релевантные (rank) — первыми; затем по источнику (app → blog → module:*), потом по id."""
    return (rank.get((c.source, str(c.key or "")), 1), order.get(c.source, 2), c.source, c.id)


async def context_block_ex(
    session: AsyncSession,
    manager: Any,
    nav_id: int = 0,
    *,
    max_chars: int = MAX_CONTEXT_CHARS,
    query: str = "",
) -> tuple[str, bool]:
    """``context_block`` + признак «была пересборка» (rebuilt).

    Возвращает ``(text, rebuilt)``: rebuilt=True — источники изменились и база
    пересобиралась (можно показать пользователю «Индексирую базу знаний…»).
    """
    rebuilt = False
    try:
        res = await ensure_fresh(session, manager, nav_id)
        rebuilt = bool(res.get("rebuilt"))
        chunks = await all_chunks(session, nav_id)
    except Exception as exc:  # noqa: BLE001 — БЗ не должна ломать чат
        logger.warning("knowledge context failed: %s", exc)
        return "", False
    if not chunks:
        return "", rebuilt
    # группируем по источнику: app → blog → module:* (стабильный порядок)
    order = {"app": 0, "blog": 1}
    # Релевантные запросу чанки (FTS) — первыми, чтобы при обрезке по max_chars
    # чат получал именно то, о чём спрашивают (а не только ранние статьи по id).
    rank: dict[tuple[str, str], int] = {}
    if query:
        try:
            hits = await search(session, nav_id, query, limit=24)
            for i, h in enumerate(hits or []):
                rank[(h.source, str(h.key or ""))] = 0 if i < 24 else 1
        except Exception as exc:  # noqa: BLE001
            logger.debug("knowledge query search failed: %s", exc)

    def sort_key(c: ChunkOut) -> tuple[int, int, str, int]:
        return _chunk_sort_key(c, order, rank)

    parts: list[str] = [f"=== {_MARKER} (актуально на момент сборки) ==="]
    used = 0
    for c in sorted(chunks, key=sort_key):
        title = (c.title or "").strip()
        text = (c.text or "").strip()
        if not text and not title:
            continue
        piece = (f"\n## {title}\n" if title else "\n") + text + "\n"
        if used + len(piece) > max_chars:
            # не влезло — дальше не добавляем (порядок приоритета сохранён)
            break
        used += len(piece)
        parts.append(piece)
    parts.append("=== КОНЕЦ БАЗЫ ЗНАНИЙ ===")
    return "\n".join(parts), rebuilt


async def context_block(
    session: AsyncSession, manager: Any, nav_id: int = 0, *, max_chars: int = MAX_CONTEXT_CHARS, query: str = ""
) -> str:
    """Текстовый блок «база знаний» для system-промпта чата (см. context_block_ex)."""
    text, _ = await context_block_ex(session, manager, nav_id, max_chars=max_chars, query=query)
    return text


def append_knowledge_to_system(payload: dict[str, Any], block: str) -> bool:
    """Дописать блок знаний в ``system`` запроса к модели (идемпотентно).

    ``system`` бывает строкой или списком блоков (Anthropic): в оба вида
    добавляем текст в конец — префикс (базовая подсказка) остаётся прежним.
    Возвращает True, если что-то дописано.
    """
    if not block:
        return False
    system = payload.get("system")
    if isinstance(system, str):
        if _MARKER in system:
            return False
        payload["system"] = (system.rstrip() + "\n\n" + block) if system.strip() else block
        return True
    if isinstance(system, list):
        for part in system:
            if isinstance(part, dict) and _MARKER in str(part.get("text") or ""):
                return False
        system.append({"type": "text", "text": block})
        return True
    payload["system"] = block
    return True


async def stats(session: AsyncSession, manager: Any, nav_id: int = 0) -> dict[str, Any]:
    """Сводка БЗ для инфо-панели «Чат»: источники, чанки, объём, время сборки."""
    provider = get_provider()
    await provider.ensure(session)
    sources = await provider.sources(session, nav_id)
    try:
        chunks = await provider.all_chunks(session, nav_id)
    except Exception:  # noqa: BLE001
        chunks = []
    total_chars = sum(len(c.text or "") + len(c.title or "") for c in chunks)
    return {
        "provider": getattr(provider, "name", "fts5"),
        "nav_id": nav_id,
        "sources": sources,
        "chunks": len(chunks),
        "chars": total_chars,
        "updated_at": max((s.get("updated_at") or "" for s in sources), default="") or None,
    }


def schedule_sync(manager: Any, nav_id: int = 0) -> asyncio.Task | None:
    """Запустить фоновую проверку версий после старта (не блокируя startup).

    Сами чанки пересобираются, только если версия источника изменилась
    (выпуск новой версии модуля/приложения, правка статьи).
    """

    async def _run() -> None:
        try:
            async with manager.database.session() as session:
                res = await ensure_fresh(session, manager, nav_id)
            if res.get("rebuilt"):
                logger.info("knowledge synced: %s", ", ".join(res["rebuilt"]))
        except BaseException:  # noqa: BLE001 — фоновая задача не должна падать наружу
            logger.warning("knowledge background sync failed", exc_info=True)

    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return None
    return loop.create_task(_run())
