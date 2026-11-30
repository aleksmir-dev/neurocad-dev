"""A demo model proving the Alembic round-trip.

Used by tests/test_migrations.py; harmless in a real app — delete it together
with the generated migration when you add the first real module.
"""

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from app.utils.models import Base


class DemoNote(Base):
    __tablename__ = "demo_notes"

    id: Mapped[int] = mapped_column(primary_key=True)
    body: Mapped[str] = mapped_column(String(200))
