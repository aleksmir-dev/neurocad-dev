# neurocad_dev/alembic/versions/2026/12/14/20261214_0006_nav_domains.py

"""Navigation: a branch can own a domain (``nc_nav.domain`` …).

A verified domain opens that branch as the root of a site: ``Host`` resolves
to the node, the catalogue starts there. Ownership is proven by a TXT record,
so the columns keep the pending status and the token used for the check.

Idempotent like the other sync migrations: a project that already added the
columns (the generator module created them before this revision existed) must
not fail on upgrade.

Revision ID: 20261214_0006
Revises: 20261212_0005
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261214_0006"
down_revision: str | None = "20261212_0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_COLUMNS = ("domain", "domain_token", "domain_status", "domain_checked_at")


def _columns() -> set[str]:
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns("nc_nav")}


def _indexes() -> set[str]:
    return {index["name"] for index in sa.inspect(op.get_bind()).get_indexes("nc_nav")}


def upgrade() -> None:
    have = _columns()
    with op.batch_alter_table("nc_nav") as batch:
        if "domain" not in have:
            batch.add_column(sa.Column("domain", sa.String(255), nullable=True))
        if "domain_status" not in have:
            batch.add_column(sa.Column("domain_status", sa.String(16), nullable=True))
        if "domain_token" not in have:
            batch.add_column(sa.Column("domain_token", sa.String(64), nullable=True))
        if "domain_checked_at" not in have:
            batch.add_column(sa.Column("domain_checked_at", sa.DateTime(timezone=True), nullable=True))
    if "uq_nc_nav_domain" not in _indexes():
        op.create_index("uq_nc_nav_domain", "nc_nav", ["domain"], unique=True)


def downgrade() -> None:
    if "uq_nc_nav_domain" in _indexes():
        op.drop_index("uq_nc_nav_domain", table_name="nc_nav")
    have = _columns()
    with op.batch_alter_table("nc_nav") as batch:
        for column in _COLUMNS:
            if column in have:
                batch.drop_column(column)
