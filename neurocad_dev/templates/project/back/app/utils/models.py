"""Declarative base shared by every model.

Import this module (never ``app.utils.db``) from models and Alembic:
``app.utils.db`` creates the async engine at import time, models must not.

``Base.metadata`` is what ``alembic/env.py`` uses for autogenerate, and it is
re-exported as ``app.utils.db.Base`` for convenience.
"""

from __future__ import annotations

from neurocad_dev.db.base import Base, TimestampMixin

__all__ = ["Base", "TimestampMixin"]
