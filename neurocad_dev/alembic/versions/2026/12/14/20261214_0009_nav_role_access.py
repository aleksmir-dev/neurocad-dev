# neurocad_dev/alembic/versions/2026/12/14/20261214_0009_nav_role_access.py

"""Права роли на карточку-экземпляр (``nc_nav_roles``).

«Любой карточке можно разрешить роль»: строка (``node_id``, ``role_code``)
открывает экземпляр модуля пользователям этой роли (``can_read`` /
``can_write``), права наследуются вниз по ветке.

Revision ID: 20261214_0009
Revises: 20261214_0008
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261214_0009"
down_revision: str | None = "20261214_0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_BIGINT = sa.BigInteger().with_variant(sa.Integer(), "sqlite").with_variant(sa.Integer(), "mysql")


def _tables() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def upgrade() -> None:
    if "nc_nav_roles" in _tables():
        return
    op.create_table(
        "nc_nav_roles",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("node_id", _BIGINT, nullable=False),
        sa.Column("role_code", sa.String(32), nullable=False),
        sa.Column("can_read", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("can_write", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.ForeignKeyConstraint(["node_id"], ["nc_nav.id"], name="fk_nc_nav_roles_node", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_nc_nav_roles"),
        sa.UniqueConstraint("node_id", "role_code", name="uq_nc_nav_roles_node_role"),
    )
    op.create_index("ix_nc_nav_roles_node_id", "nc_nav_roles", ["node_id"])
    op.create_index("ix_nc_nav_roles_role_code", "nc_nav_roles", ["role_code"])


def downgrade() -> None:
    if "nc_nav_roles" in _tables():
        op.drop_table("nc_nav_roles")
