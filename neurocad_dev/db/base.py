# neurocad_dev/db/base.py

"""Declarative base and shared mixins.

``metadata`` carries a naming convention so Alembic/PostgreSQL produce stable
constraint names (``uq_users_email`` instead of random ones) — required for
reliable migrations and downgrades.
"""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import DateTime, MetaData, func
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_name)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """Declarative base for application models."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


def load_models() -> None:
    """Import every built-in model module so ``Base.metadata`` is complete.

    SQLAlchemy only knows a table once its module is imported; a migration or a
    ``create_all`` that forgets a module silently misses its tables.
    """
    import neurocad_dev.back.auth.models  # noqa: F401
    import neurocad_dev.back.nav.models  # noqa: F401
    import neurocad_dev.back.knowledge.models  # noqa: F401


class TimestampMixin:
    """Adds ``created_at`` / ``updated_at`` columns."""

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
        onupdate=lambda: datetime.now(UTC),
        nullable=False,
    )
