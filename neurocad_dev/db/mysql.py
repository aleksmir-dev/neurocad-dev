# neurocad_dev/db/mysql.py

from __future__ import annotations

from collections.abc import AsyncIterator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

#: MySQL is optional: the engine is created lazily on the first ``init_mysql()``
#: call, so importing this module never opens a connection.
engine: AsyncEngine | None = None
SessionLocal: async_sessionmaker[AsyncSession] | None = None


async def init_mysql(url: str) -> AsyncEngine:
    """Create (once) and verify the MySQL engine for ``url``.

    Expects an async driver URL, e.g.
    ``mysql+asyncmy://user:password@host:3306/db``.
    """
    global engine, SessionLocal

    if engine is None:
        engine = create_async_engine(
            url,
            pool_size=10,
            max_overflow=20,
            pool_pre_ping=True,
        )
        SessionLocal = async_sessionmaker(
            engine,
            class_=AsyncSession,
            expire_on_commit=False,
            autoflush=False,
        )

    async with engine.connect() as conn:
        await conn.execute(text("SELECT 1"))

    return engine


async def close_mysql() -> None:
    """Dispose the MySQL engine, if it was created."""
    global engine, SessionLocal

    if engine is not None:
        await engine.dispose()
    engine = None
    SessionLocal = None


async def get_db_mysql() -> AsyncIterator[AsyncSession]:
    """Session generator for MySQL. Requires a prior ``init_mysql()``."""
    if SessionLocal is None:
        raise RuntimeError("MySQL is not initialised — call init_mysql() first")
    async with SessionLocal() as session:
        yield session
