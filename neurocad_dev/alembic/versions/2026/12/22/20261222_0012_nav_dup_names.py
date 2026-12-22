# neurocad_dev/alembic/versions/2026/12/22/20261222_0012_nav_dup_names.py

"""nc_nav: убрать уникальность имени карточки среди соседей.

Имя карточки — не первичный ключ: пользователь может создавать сколько угодно
карточек/папок с одинаковым названием на одном уровне (различаются по ``id``).
Убираем уникальный индекс ``uq_nc_nav_owner_place_name``.

Revision ID: 20261222_0012
Revises: 20261216_0011
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261222_0012"
down_revision: str | None = "20261216_0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

INDEX = "uq_nc_nav_owner_place_name"


def _index_names(table: str) -> set[str]:
    return {ix["name"] for ix in sa.inspect(op.get_bind()).get_indexes(table)}


def upgrade() -> None:
    if "nc_nav" not in set(sa.inspect(op.get_bind()).get_table_names()):
        return
    if INDEX in _index_names("nc_nav"):
        op.drop_index(INDEX, table_name="nc_nav")


def downgrade() -> None:
    if "nc_nav" not in set(sa.inspect(op.get_bind()).get_table_names()):
        return
    if INDEX not in _index_names("nc_nav"):
        op.create_index(INDEX, "nc_nav", ["user_id", "place_key", "name"], unique=True)
