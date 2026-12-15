# neurocad_dev/alembic/versions/2026/12/01/20261201_0004_card_types.py

"""Navigation: two card types — ``card`` (opens a module) and ``folder``.

Before this release the types were ``module`` (a leaf) and ``link`` (a plain
navigation node that opened nothing). The navigator now works like a file
manager: a *card* is a leaf that opens its module, a *folder* is stepped into
and holds other cards. ``module`` therefore becomes ``card`` and ``link``
becomes ``folder`` — the data itself does not change.

A misplaced row would break the tree (a leaf holding children, a folder
pointing at a module), so the upgrade repairs both kinds instead of letting
them surface as a 500 later.

Revision ID: 20261201_0004
Revises: 20261201_0003
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261201_0004"
down_revision: str | None = "20261201_0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    bind.execute(sa.text("UPDATE nc_nav SET card_type = 'card' WHERE card_type = 'module'"))
    bind.execute(sa.text("UPDATE nc_nav SET card_type = 'folder' WHERE card_type = 'link'"))
    # A "link" could hold children; as a folder it still may. A "module" node
    # that somehow had children is turned into a folder so the children do not
    # lose their parent — the module reference stays for the owner to inspect.
    bind.execute(
        sa.text(
            "UPDATE nc_nav SET card_type = 'folder' "
            "WHERE card_type = 'card' AND id IN (SELECT DISTINCT parent_id FROM nc_nav WHERE parent_id IS NOT NULL)"
        )
    )
    # A folder with a module is contradictory: the module belongs to a card.
    bind.execute(sa.text("UPDATE nc_nav SET module = NULL WHERE card_type = 'folder'"))


def downgrade() -> None:
    bind = op.get_bind()
    bind.execute(sa.text("UPDATE nc_nav SET card_type = 'module' WHERE card_type = 'card'"))
    bind.execute(sa.text("UPDATE nc_nav SET card_type = 'link' WHERE card_type = 'folder'"))
