# neurocad_dev/alembic/versions/2026/12/01/20261201_0002_navigation.py

"""Navigation: module catalogue, nav tree, roles and module rights.

Adds the tables behind "a module is code, a nav node is an instance, and all
instance data lives under ``nav_id``":

* ``nc_modules`` — catalogue of folders under /core/ (superadmin only);
* ``nc_nav`` — the tree of cards (``user_id`` = owner), soft-deleted;
* ``nc_roles`` / ``nc_role_modules`` — roles and their read/write rights per
  module; no row means no access.

Revision ID: 20261201_0002
Revises: 20261201_0001
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261201_0002"
down_revision: str | None = "20261201_0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# PG → BIGINT, SQLite/MySQL → INTEGER: SQLite only autoincrements INTEGER keys.
_BIGINT = sa.BigInteger().with_variant(sa.Integer(), "sqlite").with_variant(sa.Integer(), "mysql")


def upgrade() -> None:
    op.create_table(
        "nc_modules",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(128), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("version", sa.String(32), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("is_present", sa.Boolean(), nullable=False),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_nc_modules"),
        sa.UniqueConstraint("name", name="uq_nc_modules_name"),
    )
    op.create_index("ix_nc_modules_name", "nc_modules", ["name"])

    op.create_table(
        "nc_roles",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("is_system", sa.Boolean(), nullable=False),
        sa.Column("is_delete", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_nc_roles"),
        sa.UniqueConstraint("code", name="uq_nc_roles_code"),
    )
    op.create_index("ix_nc_roles_code", "nc_roles", ["code"])

    op.create_table(
        "nc_role_modules",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("role_id", _BIGINT, nullable=False),
        sa.Column("module", sa.String(128), nullable=False),
        sa.Column("can_read", sa.Boolean(), nullable=False),
        sa.Column("can_write", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(["role_id"], ["nc_roles.id"], name="fk_nc_role_modules_role_id_nc_roles", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_nc_role_modules"),
        sa.UniqueConstraint("role_id", "module", name="uq_nc_role_modules_role_module"),
    )
    op.create_index("ix_nc_role_modules_role_id", "nc_role_modules", ["role_id"])
    op.create_index("ix_nc_role_modules_module", "nc_role_modules", ["module"])

    op.create_table(
        "nc_nav",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", _BIGINT, nullable=False),
        sa.Column("parent_id", _BIGINT, nullable=True),
        sa.Column("module", sa.String(128), nullable=True),
        sa.Column("card_type", sa.String(16), nullable=False),
        sa.Column("name", sa.String(128), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("icon", sa.String(64), nullable=True),
        sa.Column("config", sa.Text(), nullable=True),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("shared_root_id", _BIGINT, nullable=True),
        sa.Column("is_shared", sa.Boolean(), nullable=False),
        sa.Column("is_delete", sa.Boolean(), nullable=False),
        # touched by 0003 as well; kept here so 0002 stays self-contained
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("place_key", sa.String(32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["nc_users.id"], name="fk_nc_nav_user_id_nc_users", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["parent_id"], ["nc_nav.id"], name="fk_nc_nav_parent_id_nc_nav", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["module"], ["nc_modules.name"], name="fk_nc_nav_module_nc_modules", ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["shared_root_id"], ["nc_nav.id"], name="fk_nc_nav_shared_root_id_nc_nav", ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_nc_nav"),
    )
    op.create_index("ix_nc_nav_user_id", "nc_nav", ["user_id"])
    op.create_index("ix_nc_nav_parent_id", "nc_nav", ["parent_id"])
    op.create_index("ix_nc_nav_module", "nc_nav", ["module"])
    op.create_index("ix_nc_nav_shared_root_id", "nc_nav", ["shared_root_id"])
    op.create_index("ix_nc_nav_is_delete", "nc_nav", ["is_delete"])
    # Same name among siblings; roots (NULL parent) are covered by place_key.
    op.create_index(
        "uq_nc_nav_owner_place_name", "nc_nav", ["user_id", "place_key", "name"], unique=True
    )

    op.execute("INSERT INTO nc_roles (code, title, description, is_system, is_delete, created_at, updated_at) "
               "SELECT 'admin', 'Суперадминистратор', NULL, 1, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP "
               "WHERE NOT EXISTS (SELECT 1 FROM nc_roles WHERE code = 'admin')")
    op.execute("INSERT INTO nc_roles (code, title, description, is_system, is_delete, created_at, updated_at) "
               "SELECT 'user', 'Пользователь', NULL, 1, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP "
               "WHERE NOT EXISTS (SELECT 1 FROM nc_roles WHERE code = 'user')")
    op.execute("INSERT INTO nc_roles (code, title, description, is_system, is_delete, created_at, updated_at) "
               "SELECT 'guest', 'Гость', NULL, 1, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP "
               "WHERE NOT EXISTS (SELECT 1 FROM nc_roles WHERE code = 'guest')")


def downgrade() -> None:
    for index in (
        "uq_nc_nav_owner_place_name",
        "ix_nc_nav_is_delete",
        "ix_nc_nav_shared_root_id",
        "ix_nc_nav_module",
        "ix_nc_nav_parent_id",
        "ix_nc_nav_user_id",
    ):
        op.drop_index(index, table_name="nc_nav")
    op.drop_table("nc_nav")

    op.drop_index("ix_nc_role_modules_module", table_name="nc_role_modules")
    op.drop_index("ix_nc_role_modules_role_id", table_name="nc_role_modules")
    op.drop_table("nc_role_modules")
    op.drop_table("nc_roles")

    op.drop_index("ix_nc_modules_name", table_name="nc_modules")
    op.drop_table("nc_modules")
