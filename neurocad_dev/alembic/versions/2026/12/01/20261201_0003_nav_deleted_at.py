# neurocad_dev/alembic/versions/2026/12/01/20261201_0003_nav_deleted_at.py

"""Navigation: remember when a card was deleted.

A branch removed in one go shares ``deleted_at``, so restoring the root brings
back exactly that branch; subtrees deleted separately keep their own state.
Also powers the recycle bin (``GET /nav/trash``).

The column already exists on databases created by 0002 after this release, so
the upgrade checks the schema before adding it.

Revision ID: 20261201_0003
Revises: 20261201_0002
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261201_0003"
down_revision: str | None = "20261201_0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _has_column() -> bool:
    inspector = sa.inspect(op.get_bind())
    return "deleted_at" in {column["name"] for column in inspector.get_columns("nc_nav")}


def upgrade() -> None:
    if _has_column():
        return
    with op.batch_alter_table("nc_nav") as batch:
        batch.add_column(sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    if not _has_column():
        return
    with op.batch_alter_table("nc_nav") as batch:
        batch.drop_column("deleted_at")
