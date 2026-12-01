"""The built-in schema, as an Alembic revision (applies to a brand-new database).

Used only when ``neurocad-dev migrate`` runs
``alembic upgrade head`` on an empty database: the revision builds every
``nc_*`` table from the current models, so a fresh install is "migrated" in
one step and later project revisions start from a clean ``head``.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

import neurocad_dev.back.auth.models  # noqa: F401  (registers the tables)
from neurocad_dev.db.base import Base

revision: str = "20261201_0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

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
    Base.metadata.create_all(bind=op.get_bind())


def downgrade() -> None:
    for table in _TABLES:
        op.drop_table(table)
