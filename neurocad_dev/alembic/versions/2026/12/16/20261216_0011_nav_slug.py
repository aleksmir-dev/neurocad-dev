# neurocad_dev/alembic/versions/2026/12/16/20261216_0011_nav_slug.py

"""nc_nav.slug — адрес карточки-статьи (/page/<YYYYMMDD>/<HHMMSS>).

Чтобы не потерять индексацию старых статей (нейрокад: ``/page/<дата>/<время>``),
у карточки появляется необязательный ``slug``: если он задан, карточка
HTML-страницы открывается по ``/page/<slug>`` (и на домене экземпляра
webapp). Существующие карточки остаются со ``slug = NULL``.

Revision ID: 20261216_0011
Revises: 20261215_0010
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261216_0011"
down_revision: str | None = "20261215_0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _columns(table: str) -> set[str]:
    return {col["name"] for col in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    if "nc_nav" not in set(sa.inspect(op.get_bind()).get_table_names()):
        return
    if "slug" not in _columns("nc_nav"):
        op.add_column("nc_nav", sa.Column("slug", sa.String(length=64), nullable=True))
        op.create_index("ix_nc_nav_slug", "nc_nav", ["slug"])


def downgrade() -> None:
    if "nc_nav" in set(sa.inspect(op.get_bind()).get_table_names()) and "slug" in _columns("nc_nav"):
        op.drop_index("ix_nc_nav_slug", table_name="nc_nav")
        op.drop_column("nc_nav", "slug")
