# neurocad_dev/db/postgres.py

"""PostgreSQL driver (asyncpg).

    from neurocad_dev.db.postgres import init_postgres

    engine = await init_postgres("postgresql+asyncpg://user:pass@host:5432/db")

The URL must use the ``asyncpg`` driver. A plain ``postgresql://`` /
``postgres://`` URL is normalised to ``postgresql+asyncpg://`` automatically,
so a stock ``DATABASE_URL`` written for Heroku/Docker works unchanged.
"""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

__all__ = ["normalise_url", "is_postgres_url", "init_postgres", "PREFIXES"]

PREFIXES = ("postgresql+asyncpg://", "postgres+asyncpg://")
_ALIASES = ("postgres://", "postgresql://", "postgres+asyncpg://", "postgresql+asyncpg://")


def is_postgres_url(url: str) -> bool:
    return url.startswith(_ALIASES)


def normalise_url(url: str) -> str:
    """Force the asyncpg driver and drop libpq-only query params."""
    for alias in ("postgres://", "postgresql://"):
        if url.startswith(alias):
            url = "postgresql+asyncpg://" + url[len(alias) :]
    base, _, query = url.partition("?")
    if query:
        keep = [p for p in query.split("&") if p and not p.startswith(("sslmode=", "channel_binding="))]
        url = base + ("?" + "&".join(keep) if keep else "")
    return url


def init_postgres(
    url: str,
    *,
    pool_size: int = 10,
    max_overflow: int = 20,
    echo: bool = False,
) -> tuple[AsyncEngine, async_sessionmaker[AsyncSession]]:
    """Create the engine and its session factory (no connection is opened yet)."""
    engine = create_async_engine(
        normalise_url(url),
        pool_pre_ping=True,
        pool_size=pool_size,
        max_overflow=max_overflow,
        echo=echo,
    )
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False, autoflush=False)
    return engine, factory
