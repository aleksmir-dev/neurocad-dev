# neurocad_dev/alembic/versions/2026/12/12/20261212_0005_starter_chats.py

"""Starter: chat sessions table (``nc_chats``).

The optional starter (``create_app(starter=True)``) keeps chat history in this
table: one row per chat, the JSON document the browser sends in ``data`` and
the two epoch columns its session list sorts by.

A project that never enables the starter does not need the table — the
revision is harmless when unused, and ``downgrade`` removes it cleanly.

Revision ID: 20261212_0005
Revises: 20261201_0004
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261212_0005"
down_revision: str | None = "20261201_0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# PG → BIGINT, SQLite/MySQL → INTEGER: SQLite only autoincrements INTEGER keys.
_BIGINT = sa.BigInteger().with_variant(sa.Integer(), "sqlite").with_variant(sa.Integer(), "mysql")


def upgrade() -> None:
    op.create_table(
        "nc_chats",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("user_id", _BIGINT, nullable=False),
        sa.Column("title", sa.String(255), nullable=False, server_default=""),
        sa.Column("created_at_ms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at_ms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("data", sa.Text(), nullable=False, server_default="{}"),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.ForeignKeyConstraint(
            ["user_id"], ["nc_users.id"], name="fk_nc_chats_user_id_nc_users", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_nc_chats"),
    )
    op.create_index("ix_nc_chats_user_id", "nc_chats", ["user_id"])
    op.create_index("ix_nc_chats_is_deleted", "nc_chats", ["is_deleted"])


def downgrade() -> None:
    op.drop_index("ix_nc_chats_is_deleted", table_name="nc_chats")
    op.drop_index("ix_nc_chats_user_id", table_name="nc_chats")
    op.drop_table("nc_chats")
