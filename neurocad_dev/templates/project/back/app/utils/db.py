"""Database engine, session factory and FastAPI dependencies (async only).

`DATABASE_URL` comes from settings. SQLite gets the PRAGMAs from
`neurocad_dev.db.sqlite`; MySQL is initialised lazily in `main.py` when
`MYSQL_URL` is set.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from neurocad_dev.db.sqlite import apply_sqlite_pragmas

from app.utils.config import settings
from app.utils.models import Base, TimestampMixin

__all__ = ["Base", "TimestampMixin", "DB", "engine", "SessionLocal", "get_session", "dispose_engine"]

IS_SQLITE: bool = settings.DATABASE_URL.startswith("sqlite")

engine: AsyncEngine = create_async_engine(
    settings.DATABASE_URL,
    echo=False,
    pool_pre_ping=True,
    connect_args={"check_same_thread": False} if IS_SQLITE else {},
)

if IS_SQLITE:
    apply_sqlite_pragmas(engine)

SessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def get_session() -> AsyncIterator[AsyncSession]:
    """FastAPI dependency yielding an `AsyncSession`."""
    async with SessionLocal() as session:
        yield session


DB = Annotated[AsyncSession, Depends(get_session)]


async def dispose_engine() -> None:
    await engine.dispose()
