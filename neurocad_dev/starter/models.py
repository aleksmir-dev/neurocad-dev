# neurocad_dev/starter/models.py

"""Tables owned by the optional starter (chat sessions).

Kept out of ``back/auth/models`` on purpose: a project that never enables the
starter must not grow a table it has no use for. ``create_app(starter=True)``
imports this module, which is all SQLAlchemy needs to register the table.
"""

from __future__ import annotations

from sqlalchemy import Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from neurocad_dev.db.base import Base, TimestampMixin
from neurocad_dev.db.types import BIGINT_COMPAT

__all__ = ["ChatSession"]


class ChatSession(TimestampMixin, Base):
    """One chat, stored as the JSON document the browser sends.

    The UI owns the shape of ``data`` (messages, branches, attachments); the
    server only needs ``id``/``title``/``updated_at`` to list sessions and
    ``user_id`` to keep them apart. ``created_at``/``updated_at`` as integers
    are the epochs the ported client sorts by; database timestamps stay in
    ``TimestampMixin`` for operators.
    """

    __tablename__ = "nc_chats"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_COMPAT,
        ForeignKey("nc_users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    #: epoch milliseconds — the client sorts its session list by the same value
    created_at_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    updated_at_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    data: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    is_deleted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
