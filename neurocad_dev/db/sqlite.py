# neurocad_dev/db/sqlite.py

from __future__ import annotations

from collections.abc import AsyncIterator

from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

#: PRAGMAs applied to every new SQLite connection.
#:
#: WAL — writers do not block readers (relevant for async apps that mix
#: HTTP saves with websocket/long-running work).
#: synchronous=NORMAL — safe under WAL, faster than FULL.
#: busy_timeout=30000 — wait up to 30 s on a locked DB instead of failing.
#: foreign_keys=ON — SQLite does not enforce foreign keys by default.
SQLITE_PRAGMAS: tuple[str, ...] = (
    "PRAGMA journal_mode=WAL",
    "PRAGMA synchronous=NORMAL",
    "PRAGMA busy_timeout=30000",
    "PRAGMA foreign_keys=ON",
)


def apply_sqlite_pragmas(engine: AsyncEngine) -> None:
    """Register the PRAGMA hook on an async SQLite engine (sync_engine level)."""

    @event.listens_for(engine.sync_engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, connection_record) -> None:  # noqa: ANN001
        cursor = dbapi_connection.cursor()
        try:
            for pragma in SQLITE_PRAGMAS:
                cursor.execute(pragma)
        finally:
            cursor.close()


def make_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    """Build a session factory with the project-wide defaults."""
    return async_sessionmaker(
        engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )


async def get_db_sqlite(
    session_factory: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncSession]:
    """Session generator for an explicitly provided SQLite factory."""
    async with session_factory() as session:
        yield session


async def ping(engine: AsyncEngine) -> bool:
    """Check that the engine can reach the database."""
    async with engine.connect() as conn:
        result = await conn.execute(text("SELECT 1"))
        return result.scalar_one() == 1
