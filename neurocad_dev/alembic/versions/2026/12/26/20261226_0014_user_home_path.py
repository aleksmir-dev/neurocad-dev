# neurocad_dev/alembic/versions/2026/12/26/20261226_0014_user_home_path.py

"""Персональная стартовая страница пользователя: nc_profiles.home_path.

Revision ID: 20261226_0014
Revises: 20261222_0013
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261226_0014"
down_revision: str | None = "20261222_0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    cols = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("nc_profiles")}
    if "home_path" not in cols:
        op.add_column("nc_profiles", sa.Column("home_path", sa.String(length=255), nullable=True))


def downgrade() -> None:
    op.drop_column("nc_profiles", "home_path")
