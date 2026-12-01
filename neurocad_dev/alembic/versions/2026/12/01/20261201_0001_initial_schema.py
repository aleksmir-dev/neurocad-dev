# neurocad_dev/alembic/versions/2026/12/01/20261201_0001_initial_schema.py

"""The built-in schema, as an Alembic revision (applies to a brand-new database).

Used only when ``neurocad-dev migrate`` runs
``alembic upgrade head`` on an empty database: the revision builds every
``nc_*`` table from the current models, so a fresh install is "migrated" in
one step and later project revisions start from a clean ``head``.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

from neurocad_dev.db.base import Base

# NOTE: do NOT call load_models() here. Alembic imports every revision while
# running, so it would register the *current* models in this old revision and
# create tables that later revisions own.

revision: str = "20261201_0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Only the tables this revision owned when it was written: tables added later
# belong to their own revisions and must not be dropped by this one.
_TABLES = (
    "nc_captcha",
    "nc_oauth_states",
    "nc_action_tokens",
    "nc_sessions",
    "nc_identities",
    "nc_profiles",
    "nc_settings",
    "nc_users",
)


def upgrade() -> None:
    from neurocad_dev.back.auth import models  # noqa: F401  (registers the original tables)

    own = [Base.metadata.tables[name] for name in _TABLES]
    Base.metadata.create_all(bind=op.get_bind(), tables=own)


def downgrade() -> None:
    for table in _TABLES:
        op.drop_table(table)
