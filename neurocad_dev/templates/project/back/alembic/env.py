# {{project_title}} — Alembic migration environment.

"""Alembic environment.

Schema source of truth: ``app.utils.models.Base.metadata``. Every module that
has ``app/core/<name>/models.py`` is imported automatically before the metadata
is read, so ``--autogenerate`` sees all tables without manual bookkeeping.

Do not import ``app.utils.db`` here: it creates the async engine at import.

Database URL, in priority order:

1. ``sqlalchemy.url`` from alembic.ini / ``-x sqlalchemy.url=...``;
2. ``DATABASE_URL`` from the environment (.env is read by AppSettings);
3. the app default from settings.

The app runs on an async driver; Alembic is synchronous, so the URL is
converted (``sqlite+aiosqlite`` -> ``sqlite``, ``mysql+asyncmy`` ->
``mysql+pymysql``).

Nested revisions: ``alembic/versions/<year>/<month>/<day>/<HHMMSS>_<slug>.py``
(file_template in alembic.ini, recursion enabled there). The ``_rev_path``
hook below creates the day folder when ``alembic revision`` writes a file.
"""

from __future__ import annotations

import os
from logging.config import fileConfig

from alembic import context
from alembic.script import ScriptDirectory as _ScriptDirectory
from sqlalchemy import create_engine, pool
from sqlalchemy.engine import Connection

from app.utils.config import settings
from app.utils.models import Base


def _import_all_models() -> None:
    """Import ``models.py`` of every module in app/core so metadata is complete."""
    import importlib
    from pathlib import Path

    core = Path(__file__).resolve().parents[1] / "app" / "core"
    for entry in sorted(core.iterdir()):
        if entry.is_dir() and (entry / "models.py").is_file():
            importlib.import_module(f"app.core.{entry.name}.models")


_import_all_models()

# --------------------------------------------------------------------------
# Config & logging
# --------------------------------------------------------------------------

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

if not config.get_main_option("sqlalchemy.url"):
    config.set_main_option(
        "sqlalchemy.url", os.getenv("DATABASE_URL") or settings.DATABASE_URL
    )

target_metadata = Base.metadata


def _to_sync_url(url: str) -> str:
    """``sqlite+aiosqlite://`` -> ``sqlite://``, ``mysql+asyncmy://`` -> ``mysql+pymysql://``."""
    return url.replace("+aiosqlite", "").replace("+asyncmy", "+pymysql")


# --------------------------------------------------------------------------
# Nested year/month/day versions: create the day folder before writing a file
# --------------------------------------------------------------------------

# Alembic does not create the day folder of a nested file_template. Patch the
# private helper once; it may move between Alembic releases, so degrade
# gracefully instead of hard-failing the whole migration run.
_orig_rev_path = getattr(_ScriptDirectory, "_rev_path", None)

if _orig_rev_path is not None:

    def _rev_path_hook(self, *args, **kwargs):  # noqa: ANN001, ANN201
        full_path = _orig_rev_path(self, *args, **kwargs)
        folder = os.path.dirname(full_path)
        if folder:
            os.makedirs(folder, exist_ok=True)
        return full_path

    _ScriptDirectory._rev_path = _rev_path_hook


# --------------------------------------------------------------------------
# SQLite: Boolean NOT NULL columns need a server_default for ALTER TABLE
# --------------------------------------------------------------------------

def _sqlite_bool_defaults(context_obj, revision, directives) -> None:  # noqa: ANN001
    if context_obj.dialect.name != "sqlite":
        return

    import sqlalchemy as sa

    for directive in directives:
        upgrade_ops = getattr(directive, "upgrade_ops", None)
        if upgrade_ops is None:
            continue
        for op in upgrade_ops.ops:
            columns = []
            if hasattr(op, "add_column") and hasattr(op, "column"):
                columns = [op.column]
            elif hasattr(op, "create_table") and hasattr(op, "columns"):
                columns = list(op.columns)
            for column in columns:
                if (
                    isinstance(column, sa.Column)
                    and isinstance(column.type, sa.Boolean)
                    and not column.nullable
                    and column.server_default is None
                ):
                    column.server_default = sa.text("0")


# --------------------------------------------------------------------------
# Migration runners
# --------------------------------------------------------------------------

def run_migrations_offline() -> None:
    context.configure(
        url=_to_sync_url(config.get_main_option("sqlalchemy.url") or ""),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        process_revision_directives=_sqlite_bool_defaults,
    )
    with context.begin_transaction():
        context.run_migrations()


def _run(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
        process_revision_directives=_sqlite_bool_defaults,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    url = _to_sync_url(config.get_main_option("sqlalchemy.url") or "")
    connectable = create_engine(url, poolclass=pool.NullPool)

    with connectable.connect() as connection:
        _run(connection)

    connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
