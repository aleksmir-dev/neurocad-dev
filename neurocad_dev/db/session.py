# neurocad_dev/db/session.py

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

_DEFAULT_SQLITE_URL = "sqlite+aiosqlite:///./app.db"

DATABASE_URL: str = os.getenv("DATABASE_URL", "") or _DEFAULT_SQLITE_URL
IS_SQLITE: bool = DATABASE_URL.startswith("sqlite")

engine: AsyncEngine = create_async_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    echo=False,
    # SQLite's async adapter wants check_same_thread=False.
    connect_args={"check_same_thread": False} if IS_SQLITE else {},
)

if IS_SQLITE:
    from neurocad_dev.db.sqlite import apply_sqlite_pragmas

    apply_sqlite_pragmas(engine)

SessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def get_session() -> AsyncIterator[AsyncSession]:
    """FastAPI dependency yielding an ``AsyncSession``."""
    async with SessionLocal() as session:
        yield session


DB = Annotated[AsyncSession, Depends(get_session)]
