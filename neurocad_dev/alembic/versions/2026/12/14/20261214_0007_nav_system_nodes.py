# neurocad_dev/alembic/versions/2026/12/14/20261214_0007_nav_system_nodes.py

"""Навигация: системные узлы — «Пользователи» и папка каждого пользователя.

Одно дерево на проект: корень у суперадмина; в корне — неудаляемая папка
«Пользователи» (``system_key = 'users'``), внутри неё — папка пользователя;
она и есть корень дерева этого пользователя. Строки помечены ``is_system``.

Revision ID: 20261214_0007
Revises: 20261214_0006
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261214_0007"
down_revision: str | None = "20261214_0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _columns() -> set[str]:
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns("nc_nav")}


def _indexes() -> set[str]:
    return {index["name"] for index in sa.inspect(op.get_bind()).get_indexes("nc_nav")}


def upgrade() -> None:
    have = _columns()
    with op.batch_alter_table("nc_nav") as batch:
        if "is_system" not in have:
            batch.add_column(sa.Column("is_system", sa.Boolean(), nullable=False, server_default=sa.false()))
        if "system_key" not in have:
            batch.add_column(sa.Column("system_key", sa.String(64), nullable=True))
    if "uq_nc_nav_system_key" not in _indexes():
        op.create_index("uq_nc_nav_system_key", "nc_nav", ["system_key"], unique=True)


def downgrade() -> None:
    if "uq_nc_nav_system_key" in _indexes():
        op.drop_index("uq_nc_nav_system_key", table_name="nc_nav")
    have = _columns()
    with op.batch_alter_table("nc_nav") as batch:
        if "system_key" in have:
            batch.drop_column("system_key")
        if "is_system" in have:
            batch.drop_column("is_system")
