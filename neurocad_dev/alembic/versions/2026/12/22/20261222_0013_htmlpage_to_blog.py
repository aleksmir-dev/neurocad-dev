# neurocad_dev/alembic/versions/2026/12/22/20261222_0013_htmlpage_to_blog.py

"""Модуль «HTML-страница» (htmlpage) → «Блог» (blog).

* таблица страниц ``nc_htmlpage_pages`` → ``nc_blog_pages``;
* ``nc_nav.module`` = 'htmlpage' → 'blog' (карточки страниц);
* ``nc_modules``: строка htmlpage → blog (старую строку «blog» от порта
  блога — удалить, если она есть: имя модуля теперь занято библиотечным);
* ``nc_role_modules``: право на htmlpage → blog.

Revision ID: 20261222_0013
Revises: 20261222_0012
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261222_0013"
down_revision: str | None = "20261222_0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_TABLE = "nc_htmlpage_pages"
NEW_TABLE = "nc_blog_pages"


def _tables() -> set[str]:
    return set(sa.inspect(op.get_bind()).get_table_names())


def upgrade() -> None:
    tables = _tables()
    if OLD_TABLE in tables and NEW_TABLE not in tables:
        op.rename_table(OLD_TABLE, NEW_TABLE)

    bind = op.get_bind()
    if "nc_nav" in tables:
        bind.execute(sa.text("UPDATE nc_nav SET module = 'blog' WHERE module = 'htmlpage'"))
    if "nc_role_modules" in tables:
        bind.execute(sa.text("UPDATE nc_role_modules SET module = 'blog' WHERE module = 'htmlpage'"))
    if "nc_modules" in tables:
        names = {r[0] for r in bind.execute(sa.text("SELECT name FROM nc_modules"))}
        if "htmlpage" in names:
            if "blog" in names:
                bind.execute(sa.text("DELETE FROM nc_modules WHERE name = 'blog'"))
            bind.execute(sa.text("UPDATE nc_modules SET name = 'blog' WHERE name = 'htmlpage'"))


def downgrade() -> None:
    tables = _tables()
    if NEW_TABLE in tables and OLD_TABLE not in tables:
        op.rename_table(NEW_TABLE, OLD_TABLE)
    bind = op.get_bind()
    if "nc_nav" in tables:
        bind.execute(sa.text("UPDATE nc_nav SET module = 'htmlpage' WHERE module = 'blog'"))
    if "nc_role_modules" in tables:
        bind.execute(sa.text("UPDATE nc_role_modules SET module = 'htmlpage' WHERE module = 'blog'"))
    if "nc_modules" in tables:
        bind.execute(sa.text("UPDATE nc_modules SET name = 'htmlpage' WHERE name = 'blog'"))
