# neurocad_dev/db/types.py

"""Portable column types for SQLite / PostgreSQL / MySQL.

SQLite only auto-increments an ``INTEGER PRIMARY KEY``: a ``BIGINT`` primary
key silently loses autoincrement. PostgreSQL prefers ``BIGSERIAL``. Rendering
BIGINT on PostgreSQL and INTEGER elsewhere keeps one set of models portable.
"""

from __future__ import annotations

from sqlalchemy import BigInteger, Integer

__all__ = ["BIGINT_COMPAT"]

#: BIGINT on PostgreSQL, INTEGER on SQLite / MySQL.
BIGINT_COMPAT = BigInteger().with_variant(Integer, "sqlite").with_variant(Integer, "mysql")
