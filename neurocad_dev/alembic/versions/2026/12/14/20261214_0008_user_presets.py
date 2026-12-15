# neurocad_dev/alembic/versions/2026/12/14/20261214_0008_user_presets.py

"""Пользователи: признак предустановленного (admin, guest).

``admin`` и ``guest`` — предустановленные неудаляемые пользователи: их
нельзя удалить, снять роль или заблокировать. ``is_preset`` отличает их от
обычных учёток; ``guest`` — запись-«заглушка» без пароля (вход запрещён),
она нужна как владелец «корня» гостевого пространства.

Revision ID: 20261214_0008
Revises: 20261214_0007
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261214_0008"
down_revision: str | None = "20261214_0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _columns() -> set[str]:
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns("nc_users")}


def upgrade() -> None:
    have = _columns()
    if "is_preset" not in have:
        with op.batch_alter_table("nc_users") as batch:
            batch.add_column(
                sa.Column("is_preset", sa.Boolean(), nullable=False, server_default=sa.false())
            )
    # существующий суперадмин — предустановленный
    op.execute(sa.text("UPDATE nc_users SET is_preset = 1 WHERE role = 'admin'"))


def downgrade() -> None:
    have = _columns()
    if "is_preset" in have:
        with op.batch_alter_table("nc_users") as batch:
            batch.drop_column("is_preset")
