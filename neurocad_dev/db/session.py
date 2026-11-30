from __future__ import annotations

import os
from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

_DEFAULT_URL = "sqlite:///./app.db"

engine = create_engine(
    os.getenv("DATABASE_URL", _DEFAULT_URL),
    pool_pre_ping=True,
    connect_args={"check_same_thread": False}
    if os.getenv("DATABASE_URL", _DEFAULT_URL).startswith("sqlite")
    else {},
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_session() -> Iterator[Session]:
    """FastAPI dependency yielding a SQLAlchemy session."""
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


DB = Annotated[Session, Depends(get_session)]
