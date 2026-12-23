# neurocad_dev/back/knowledge/provider.py
#
# Абстрактный провайдер базы знаний и встроенная реализация на SQLite FTS5.
#
# Контракт провайдера (можно подменить: векторный индекс, внешний сервис…):
#
#   sync_source(session, nav_id, source, version, chunks)  — заменить чанки источника
#   delete_source(session, nav_id, source)                 — удалить источник
#   search(session, nav_id, query, limit)                  — поиск, чанки по релевантности
#   all_chunks(session, nav_id)                            — все чанки экземпляра
#   sources(session, nav_id)                               — версии/счётчики источников
#
# Встроенный FTS5Provider: локальный полнотекстовый индекс (SQLite FTS5, bm25) —
# бесплатно, без внешних сервисов; русский/английский через unicode61 + префиксы.

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import delete as sa_delete
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from .models import KnowledgeChunk, KnowledgeSource

__all__ = [
    "ChunkIn",
    "KnowledgeProvider",
    "FTS5Provider",
    "get_provider",
    "set_provider",
    "register_provider",
    "providers",
]

logger = logging.getLogger("neurocad_dev.knowledge")


@dataclass(slots=True)
class ChunkIn:
    """Чанк от источника (то, что источник отдаёт сборщику)."""

    key: str
    title: str = ""
    text: str = ""
    tags: str = ""


@dataclass(slots=True)
class ChunkOut:
    """Чанк из базы знаний."""

    id: int = 0
    source: str = ""
    key: str = ""
    title: str = ""
    text: str = ""
    tags: str = ""
    score: float = 0.0
    meta: dict[str, Any] = field(default_factory=dict)


class KnowledgeProvider:
    """Интерфейс провайдера базы знаний."""

    name: str = "base"

    async def ensure(self, session: AsyncSession) -> None:  # pragma: no cover - интерфейс
        """Создать структуры хранения (идемпотентно)."""

    async def sync_source(
        self, session: AsyncSession, nav_id: int, source: str, version: str, chunks: list[ChunkIn]
    ) -> int:
        raise NotImplementedError

    async def delete_source(self, session: AsyncSession, nav_id: int, source: str) -> None:
        raise NotImplementedError

    async def search(
        self, session: AsyncSession, nav_id: int, query: str, limit: int = 8
    ) -> list[ChunkOut]:
        raise NotImplementedError

    async def all_chunks(self, session: AsyncSession, nav_id: int) -> list[ChunkOut]:
        raise NotImplementedError

    async def sources(self, session: AsyncSession, nav_id: int) -> list[dict[str, Any]]:
        raise NotImplementedError


# ---------------------------------------------------------------- FTS5


_FTS_TABLE = "nc_knowledge_fts"
_STOP = {
    "как", "что", "это", "мне", "мой", "мои", "моя", "есть", "был", "была", "было",
    "для", "про", "при", "или", "если", "ещё", "еще", "так", "вот", "где", "чем",
    "когда", "почему", "нужно", "можно", "надо", "вас", "ваш", "тебе", "без",
    "над", "под", "тоже", "очень", "сейчас", "пожалуйста", "расскажи", "подробнее",
    "скажи", "можешь", "хочу", "знаю", "делать", "такое", "такой", "какой", "куда",
    "ли", "же", "бы", "не", "на", "по", "из", "за", "от", "до", "со", "ко", "то",
}


def _terms(query: str) -> list[str]:
    words = re.findall(r"[0-9A-Za-zА-Яа-яЁё]{2,}", (query or "").lower())
    return [w for w in words if w not in _STOP][:12]


def _fts_query(terms: list[str]) -> str:
    safe: list[str] = []
    for t in terms:
        clean = re.sub(r"[^0-9A-Za-zА-Яа-яЁё]", "", t)
        if len(clean) >= 2:
            safe.append(f'"{clean}"*')
    return " OR ".join(safe)


class FTS5Provider(KnowledgeProvider):
    """Встроенная база знаний: SQLite FTS5 (bm25), локально и бесплатно."""

    name = "fts5"

    async def ensure(self, session: AsyncSession) -> None:
        # виртуальная таблица FTS5 (её не создаёт create_all)
        await session.execute(
            text(
                f"CREATE VIRTUAL TABLE IF NOT EXISTS {_FTS_TABLE} USING fts5("
                "chunk_id UNINDEXED, nav_id UNINDEXED, source UNINDEXED, title, text, tags, "
                "tokenize='unicode61')"
            )
        )
        await session.commit()

    async def sync_source(
        self, session: AsyncSession, nav_id: int, source: str, version: str, chunks: list[ChunkIn]
    ) -> int:
        await self.ensure(session)
        # старые чанки источника (и строки индекса) — прочь, новые — на их место
        old_ids = (
            await session.execute(
                select(KnowledgeChunk.id).where(
                    KnowledgeChunk.nav_id == nav_id, KnowledgeChunk.source == source
                )
            )
        ).scalars().all()
        if old_ids:
            placeholders = ",".join(str(int(i)) for i in old_ids)
            await session.execute(
                text(f"DELETE FROM {_FTS_TABLE} WHERE chunk_id IN ({placeholders})")
            )
            await session.execute(
                sa_delete(KnowledgeChunk).where(KnowledgeChunk.id.in_(old_ids))
            )
        # уникальность внутри источника: ключ считается от source, если не задан
        seen: set[str] = set()
        rows: list[KnowledgeChunk] = []
        for item in chunks:
            key = (item.key or f"{source}:{len(seen) + 1}").strip()
            if key in seen:
                continue
            seen.add(key)
            rows.append(
                KnowledgeChunk(
                    nav_id=nav_id,
                    source=source,
                    key=key,
                    title=(item.title or "")[:300],
                    text=item.text or "",
                    tags=(item.tags or "")[:400],
                )
            )
        session.add_all(rows)
        await session.flush()
        for row in rows:
            await session.execute(
                text(
                    f"INSERT INTO {_FTS_TABLE} (chunk_id, nav_id, source, title, text, tags) "
                    "VALUES (:id, :nav, :src, :title, :text, :tags)"
                ),
                {
                    "id": row.id,
                    "nav": nav_id,
                    "src": source,
                    "title": row.title,
                    "text": row.text,
                    "tags": row.tags,
                },
            )
        await self._set_source(session, nav_id, source, version, len(rows))
        await session.commit()
        return len(rows)

    async def delete_source(self, session: AsyncSession, nav_id: int, source: str) -> None:
        await self.ensure(session)
        old_ids = (
            await session.execute(
                select(KnowledgeChunk.id).where(
                    KnowledgeChunk.nav_id == nav_id, KnowledgeChunk.source == source
                )
            )
        ).scalars().all()
        if old_ids:
            placeholders = ",".join(str(int(i)) for i in old_ids)
            await session.execute(text(f"DELETE FROM {_FTS_TABLE} WHERE chunk_id IN ({placeholders})"))
            await session.execute(sa_delete(KnowledgeChunk).where(KnowledgeChunk.id.in_(old_ids)))
        await session.execute(
            sa_delete(KnowledgeSource).where(
                KnowledgeSource.nav_id == nav_id, KnowledgeSource.source == source
            )
        )
        await session.commit()

    async def _set_source(
        self, session: AsyncSession, nav_id: int, source: str, version: str, count: int
    ) -> None:
        row = await session.get(KnowledgeSource, (nav_id, source))
        if row is None:
            session.add(
                KnowledgeSource(nav_id=nav_id, source=source, version=version, chunk_count=count)
            )
        else:
            row.version = version
            row.chunk_count = count

    async def search(
        self, session: AsyncSession, nav_id: int, query: str, limit: int = 8
    ) -> list[ChunkOut]:
        await self.ensure(session)
        terms = _terms(query)
        if not terms:
            return []
        match = _fts_query(terms)
        try:
            rows = (
                await session.execute(
                    text(
                        f"SELECT chunk_id, bm25({_FTS_TABLE}, 0, 0, 0, 4.0, 1.0, 2.0) AS rank "
                        f"FROM {_FTS_TABLE} WHERE nav_id = :nav AND {_FTS_TABLE} MATCH :q "
                        "ORDER BY rank LIMIT :lim"
                    ),
                    {"nav": nav_id, "q": match, "lim": max(1, min(int(limit), 50))},
                )
            ).all()
        except Exception as exc:  # noqa: BLE001 — кривой запрос не должен ронять чат
            logger.warning("knowledge search failed: %s", exc)
            return []
        out: list[ChunkOut] = []
        for chunk_id, rank in rows:
            chunk = await session.get(KnowledgeChunk, int(chunk_id))
            if chunk is None:
                continue
            out.append(
                ChunkOut(
                    id=chunk.id, source=chunk.source, key=chunk.key,
                    title=chunk.title, text=chunk.text, tags=chunk.tags,
                    score=-float(rank or 0.0),
                )
            )
        return out

    async def all_chunks(self, session: AsyncSession, nav_id: int) -> list[ChunkOut]:
        rows = (
            await session.execute(
                select(KnowledgeChunk)
                .where(KnowledgeChunk.nav_id == nav_id)
                .order_by(KnowledgeChunk.source, KnowledgeChunk.id)
            )
        ).scalars().all()
        return [
            ChunkOut(id=r.id, source=r.source, key=r.key, title=r.title, text=r.text, tags=r.tags)
            for r in rows
        ]

    async def sources(self, session: AsyncSession, nav_id: int) -> list[dict[str, Any]]:
        rows = (
            await session.execute(
                select(KnowledgeSource)
                .where(KnowledgeSource.nav_id == nav_id)
                .order_by(KnowledgeSource.source)
            )
        ).scalars().all()
        return [
            {
                "source": r.source,
                "version": r.version,
                "chunks": int(r.chunk_count or 0),
                "updated_at": r.updated_at.isoformat() if r.updated_at else None,
            }
            for r in rows
        ]


# ---------------------------------------------------------------- реестр провайдеров

_PROVIDERS: dict[str, KnowledgeProvider] = {}
_DEFAULT: str = "fts5"


def register_provider(name: str, provider: KnowledgeProvider) -> None:
    """Зарегистрировать провайдера базы знаний ('' по умолчанию — fts5)."""
    _PROVIDERS[name] = provider


def providers() -> dict[str, KnowledgeProvider]:
    return dict(_PROVIDERS)


def set_provider(name: str) -> None:
    global _DEFAULT
    if name not in _PROVIDERS:
        raise KeyError(name)
    _DEFAULT = name


def get_provider(name: str | None = None) -> KnowledgeProvider:
    """Провайдер базы знаний по умолчанию (или по имени)."""
    if not _PROVIDERS:
        _PROVIDERS["fts5"] = FTS5Provider()
    key = name or _DEFAULT
    return _PROVIDERS.get(key) or next(iter(_PROVIDERS.values()))


_PROVIDERS.setdefault("fts5", FTS5Provider())
