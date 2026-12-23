# neurocad_dev/back/knowledge/models.py
#
# Таблицы базы знаний: чанки (nc_knowledge_chunks) и версии источников
# (nc_knowledge_sources). Полнотекстовый индекс — виртуальная таблица FTS5
# nc_knowledge_fts (создаётся провайдером FTS5Provider, не ORM).

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from neurocad_dev.db.base import Base


def _utcnow() -> datetime:
    return datetime.now(UTC)


class KnowledgeChunk(Base):
    """Один чанк знаний: заголовок + текст, привязан к источнику и экземпляру.

    ``source`` — кто рассказал: ``app``, ``module:<name>``, ``blog`` или любой
    зарегистрированный источник; ``key`` — стабильный ключ чанка внутри
    источника (``<source>:<anchor>``). ``nav_id`` — экземпляр webapp
    (0 — корневой): у каждого приложения своя база знаний.
    """

    __tablename__ = "nc_knowledge_chunks"
    __table_args__ = (UniqueConstraint("nav_id", "source", "key", name="uq_knowledge_chunk_key"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    nav_id: Mapped[int] = mapped_column(Integer, default=0, nullable=False, index=True)
    source: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    key: Mapped[str] = mapped_column(String(200), nullable=False)
    title: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    tags: Mapped[str] = mapped_column(String(400), default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(default=_utcnow, nullable=False)


class KnowledgeSource(Base):
    """Версия источника: чем она новее, тем «актуальнее» его чанки.

    Обновление — по смене версии источника (новый релиз модуля, правка статьи,
    изменения приложения): сборщик сравнивает вычисленную версию с сохранённой
    и пересобирает чанки только изменившихся источников.
    """

    __tablename__ = "nc_knowledge_sources"

    nav_id: Mapped[int] = mapped_column(Integer, primary_key=True, default=0, nullable=False)
    source: Mapped[str] = mapped_column(String(128), primary_key=True, nullable=False)
    version: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    chunk_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(default=_utcnow, nullable=False)
