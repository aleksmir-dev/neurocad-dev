# neurocad_dev/back/knowledge/__init__.py
#
# База знаний neurocad-dev: абстрактный провайдер (локальный FTS5 по умолчанию),
# источники (приложение, модули, статьи), сборка по версиям и контекст для чата.

from __future__ import annotations

from .provider import (
    ChunkIn,
    ChunkOut,
    FTS5Provider,
    KnowledgeProvider,
    get_provider,
    providers,
    register_provider,
    set_provider,
)
from .sources import register_source, registered_sources, split_markdown, html_to_text
from .sync import (
    MAX_CONTEXT_CHARS,
    all_chunks,
    append_knowledge_to_system,
    context_block,
    context_block_ex,
    ensure_fresh,
    rebuild,
    schedule_sync,
    search,
    stats,
)

__all__ = [
    "ChunkIn",
    "ChunkOut",
    "FTS5Provider",
    "KnowledgeProvider",
    "get_provider",
    "providers",
    "register_provider",
    "set_provider",
    "register_source",
    "registered_sources",
    "split_markdown",
    "html_to_text",
    "MAX_CONTEXT_CHARS",
    "all_chunks",
    "append_knowledge_to_system",
    "context_block",
    "context_block_ex",
    "ensure_fresh",
    "rebuild",
    "schedule_sync",
    "search",
    "stats",
]
