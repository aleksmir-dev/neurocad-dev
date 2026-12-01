# neurocad_dev/db/database.py

"""One database object for every supported backend.

``Database`` picks the async driver from the URL — this is the only place in
the library that knows about SQLite / PostgreSQL / MySQL:

===========================  ===========================================
``sqlite+aiosqlite://``      SQLite file (WAL, busy_timeout, FKs on)
``postgresql+asyncpg://``    PostgreSQL (also plain ``postgresql://``)
``postgres://``              alias for PostgreSQL, normalised to asyncpg
``mysql+asyncmy://``         MySQL / MariaDB
===========================  ===========================================

    from neurocad_dev.db import Database

    db = Database(url)                 # no connection yet
    async with db.session() as s: ...  # one transaction
    await db.create_all(Base.metadata) # dev convenience / tests
    await db.dispose()

FastAPI integration (the library does this automatically):

    Session = db.dependency()          # Annotated[AsyncSession, Depends(...)]
"""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends
from sqlalchemy import MetaData, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from neurocad_dev.db.postgres import init_postgres, is_postgres_url

__all__ = ["Database", "is_postgres_url", "resolve_url"]

DEFAULT_SQLITE_URL = "sqlite+aiosqlite:///./app.db"


def resolve_url(url: str | None = None) -> str:
    """Explicit URL, else ``DATABASE_URL``, else SQLite file in the cwd."""
    return url or os.getenv("DATABASE_URL", "").strip() or DEFAULT_SQLITE_URL


class Database:
    def __init__(
        self,
        url: str | None = None,
        *,
        echo: bool = False,
        pool_size: int = 10,
        max_overflow: int = 20,
        auto_create: bool = True,
    ) -> None:
        self.url = resolve_url(url)
        self.is_sqlite = self.url.startswith("sqlite")
        self.is_postgres = is_postgres_url(self.url)
        self.kind = "sqlite" if self.is_sqlite else "postgres" if self.is_postgres else "mysql"
        self.auto_create = auto_create
        self.echo = echo

        if self.is_postgres:
            self.engine, self._factory = init_postgres(
                self.url, pool_size=pool_size, max_overflow=max_overflow, echo=echo
            )
        else:
            connect_args: dict[str, Any] = {"check_same_thread": False} if self.is_sqlite else {}
            kwargs: dict[str, Any] = {"pool_pre_ping": True, "echo": echo, "connect_args": connect_args}
            if not self.is_sqlite:
                kwargs.update(pool_size=pool_size, max_overflow=max_overflow)
            self.engine = create_async_engine(self.url, **kwargs)
            self._factory = async_sessionmaker(
                self.engine, class_=AsyncSession, expire_on_commit=False, autoflush=False
            )

        if self.is_sqlite:
            from neurocad_dev.db.sqlite import apply_sqlite_pragmas

            apply_sqlite_pragmas(self.engine)

    # ---- sessions ----------------------------------------------------

    @property
    def sessionmaker(self) -> async_sessionmaker[AsyncSession]:
        return self._factory

    @asynccontextmanager
    async def session(self) -> AsyncIterator[AsyncSession]:
        async with self._factory() as session:
            yield session

    def dependency(self) -> Any:
        """FastAPI dependency: ``Annotated[AsyncSession, Depends(dep)]``."""
        factory = self._factory

        async def get_session() -> AsyncIterator[AsyncSession]:
            async with factory() as session:
                yield session

        return Depends(get_session)

    def annotated(self) -> Any:
        """Convenience alias: same object as :meth:`dependency`."""
        return self.dependency()

    # ---- schema ------------------------------------------------------

    async def create_all(self, metadata: MetaData) -> None:
        async with self.engine.begin() as conn:
            await conn.run_sync(metadata.create_all)

    async def drop_all(self, metadata: MetaData) -> None:
        async with self.engine.begin() as conn:
            await conn.run_sync(metadata.drop_all)

    async def current_revision(self, version_table: str = "nc_alembic_version") -> str | None:
        """Revision recorded by Alembic, or ``None`` when the table is absent."""
        from sqlalchemy import inspect

        from alembic.runtime.migration import MigrationContext

        def read(sync_conn: Any) -> str | None:
            if not inspect(sync_conn).has_table(version_table):
                return None
            return MigrationContext.configure(sync_conn, opts={"version_table": version_table}).get_current_revision()

        async with self.engine.connect() as conn:
            return await conn.run_sync(read)

    async def ping(self) -> bool:
        async with self.engine.connect() as conn:
            return (await conn.execute(text("SELECT 1"))).scalar_one() == 1

    async def dispose(self) -> None:
        await self.engine.dispose()

