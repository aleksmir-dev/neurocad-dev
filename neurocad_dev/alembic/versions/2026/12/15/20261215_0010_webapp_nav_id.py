# neurocad_dev/alembic/versions/2026/12/15/20261215_0010_webapp_nav_id.py

"""webapp: экземпляры в таблицах модулей (nav_id) + таблица HTML-страниц.

Модель «webapp»:
  * корневой экземпляр платформы — ``nav_id = 0`` (карточки нет: корень дерева);
  * дочерний экземпляр — карточка ``nc_nav.module = 'webapp'``, её ``id`` = nav_id.

Что делаем:
  * ``nc_users.nav_id`` (пользователь принадлежит экземпляру webapp, 0 — корень);
    уникальность email/username — в рамках экземпляра (``nav_id, email``);
  * ``nc_sessions.nav_id`` — сессия привязана к экземпляру;
  * ``nc_roles.nav_id`` — роли экземпляра (код уникален в рамках экземпляра);
  * ``nc_settings.nav_id`` — настройки экземпляра (PK ``nav_id, key``);
  * ``nc_htmlpage_pages(nav_id, id, title, html, updated_at)`` — одна таблица
    модуля «HTML-страница» вместо ``nc_e<nav_id>_pages``; существующие данные
    ``nc_e<id>_pages`` переносятся сюда с их nav_id.

Все существующие строки получают ``nav_id = 0`` (корневой webapp).

Revision ID: 20261215_0010
Revises: 20261214_0009
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261215_0010"
down_revision: str | None = "20261214_0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _tables() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def _columns(table: str) -> set[str]:
    return {col["name"] for col in sa.inspect(op.get_bind()).get_columns(table)}


def _has_index(table: str, name: str) -> bool:
    return any(ix["name"] == name for ix in sa.inspect(op.get_bind()).get_indexes(table))


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name
    tables = _tables()

    # ---- nc_users: nav_id + уникальность (nav_id, email/username) -----------
    if "nc_users" in tables and "nav_id" not in _columns("nc_users"):
        if dialect == "sqlite":
            # SQLite: пересобираем таблицу: старые UNIQUE-индексы email/username
            # заменяются на составные (nav_id, ...).
            op.execute("ALTER TABLE nc_users ADD COLUMN nav_id INTEGER NOT NULL DEFAULT 0")
            op.execute("DROP INDEX IF EXISTS ix_nc_users_email")
            op.execute("DROP INDEX IF EXISTS ix_nc_users_username")
            op.create_index("ix_nc_users_email", "nc_users", ["email"])
            op.create_index("ix_nc_users_username", "nc_users", ["username"])
            op.create_index("ix_nc_users_nav_id", "nc_users", ["nav_id"])
            op.create_index("uq_nc_users_nav_email", "nc_users", ["nav_id", "email"], unique=True)
            op.create_index("uq_nc_users_nav_username", "nc_users", ["nav_id", "username"], unique=True)
        else:
            with op.batch_alter_table("nc_users") as batch:
                batch.add_column(sa.Column("nav_id", sa.Integer(), nullable=False, server_default="0"))
                batch.drop_index("ix_nc_users_email")
                batch.drop_index("ix_nc_users_username")
                batch.create_index("ix_nc_users_email", ["email"])
                batch.create_index("ix_nc_users_username", ["username"])
                batch.create_index("ix_nc_users_nav_id", ["nav_id"])
                batch.create_index("uq_nc_users_nav_email", ["nav_id", "email"], unique=True)
                batch.create_index("uq_nc_users_nav_username", ["nav_id", "username"], unique=True)

    # ---- nc_sessions: nav_id ------------------------------------------------
    if "nc_sessions" in tables and "nav_id" not in _columns("nc_sessions"):
        op.add_column("nc_sessions", sa.Column("nav_id", sa.Integer(), nullable=False, server_default="0"))
        if not _has_index("nc_sessions", "ix_nc_sessions_nav_id"):
            op.create_index("ix_nc_sessions_nav_id", "nc_sessions", ["nav_id"])

    # ---- nc_roles: nav_id + уникальность (nav_id, code) ---------------------
    if "nc_roles" in tables and "nav_id" not in _columns("nc_roles"):
        if dialect == "sqlite":
            op.execute("ALTER TABLE nc_roles ADD COLUMN nav_id INTEGER NOT NULL DEFAULT 0")
            # пересобираем таблицу, чтобы снять UNIQUE(code)
            op.execute(
                "CREATE TABLE nc_roles_new ("
                "id INTEGER NOT NULL, nav_id INTEGER NOT NULL DEFAULT 0, code VARCHAR(32) NOT NULL, "
                "title VARCHAR(120) NOT NULL, description TEXT, is_system BOOLEAN NOT NULL, "
                "is_delete BOOLEAN NOT NULL, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL, "
                "CONSTRAINT pk_nc_roles PRIMARY KEY (id), "
                "CONSTRAINT uq_nc_roles_nav_code UNIQUE (nav_id, code))"
            )
            op.execute(
                "INSERT INTO nc_roles_new (id, nav_id, code, title, description, is_system, is_delete, "
                "created_at, updated_at) SELECT id, nav_id, code, title, description, is_system, "
                "is_delete, created_at, updated_at FROM nc_roles"
            )
            op.execute("DROP TABLE nc_roles")
            op.execute("ALTER TABLE nc_roles_new RENAME TO nc_roles")
            op.execute("DROP INDEX IF EXISTS ix_nc_roles_code")
            op.create_index("ix_nc_roles_code", "nc_roles", ["code"])
            op.create_index("ix_nc_roles_nav_id", "nc_roles", ["nav_id"])
        else:
            with op.batch_alter_table("nc_roles", recreate="always") as batch:
                batch.add_column(sa.Column("nav_id", sa.Integer(), nullable=False, server_default="0"))
                batch.drop_constraint("uq_nc_roles_code", type_="unique")
                batch.create_index("ix_nc_roles_code", ["code"])
                batch.create_index("ix_nc_roles_nav_id", ["nav_id"])
                batch.create_index("uq_nc_roles_nav_code", ["nav_id", "code"], unique=True)

    # ---- nc_settings: PK (key) -> PK (nav_id, key) --------------------------
    if "nc_settings" in tables and "nav_id" not in _columns("nc_settings"):
        if dialect == "sqlite":
            op.execute("ALTER TABLE nc_settings ADD COLUMN nav_id INTEGER NOT NULL DEFAULT 0")
            op.execute(
                "CREATE TABLE nc_settings_new ("
                "nav_id INTEGER NOT NULL DEFAULT 0, \"key\" VARCHAR(64) NOT NULL, value TEXT, "
                "is_secret BOOLEAN NOT NULL, updated_at DATETIME NOT NULL, "
                "CONSTRAINT pk_nc_settings PRIMARY KEY (nav_id, \"key\"))"
            )
            op.execute(
                "INSERT INTO nc_settings_new (nav_id, \"key\", value, is_secret, updated_at) "
                "SELECT nav_id, \"key\", value, is_secret, updated_at FROM nc_settings"
            )
            op.execute("DROP TABLE nc_settings")
            op.execute("ALTER TABLE nc_settings_new RENAME TO nc_settings")
        else:
            with op.batch_alter_table("nc_settings", recreate="always") as batch:
                batch.add_column(sa.Column("nav_id", sa.Integer(), nullable=False, server_default="0"))
                batch.drop_constraint("pk_nc_settings", type_="primary")
                batch.create_primary_key("pk_nc_settings", ["nav_id", "key"])

    # ---- nc_htmlpage_pages: одна таблица модуля (nav_id, id, ...) -----------
    if "nc_htmlpage_pages" not in tables:
        op.create_table(
            "nc_htmlpage_pages",
            sa.Column("nav_id", sa.Integer(), nullable=False),
            sa.Column("id", sa.String(64), nullable=False),
            sa.Column("title", sa.String(200), nullable=True),
            sa.Column("html", sa.Text(), nullable=True),
            sa.Column("updated_at", sa.String(64), nullable=True),
            sa.PrimaryKeyConstraint("nav_id", "id", name="pk_nc_htmlpage_pages"),
        )
        for table in sorted(tables):
            if table.startswith("nc_e") and table.endswith("_pages"):
                middle = table[len("nc_e") : -len("_pages")]
                if not middle.isdigit():
                    continue
                nav_id = int(middle)
                try:
                    op.execute(
                        sa.text(
                            "INSERT INTO nc_htmlpage_pages (nav_id, id, title, html, updated_at) "
                            f"SELECT {nav_id}, id, title, html, updated_at FROM {table}"
                        )
                    )
                except Exception:  # noqa: BLE001 - старая таблица могла быть неполной
                    pass


def downgrade() -> None:
    if "nc_htmlpage_pages" in _tables():
        op.drop_table("nc_htmlpage_pages")
