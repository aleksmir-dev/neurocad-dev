# neurocad_dev/back/auth/utils.py

"""Small helpers shared by the auth layer."""

from __future__ import annotations

import hashlib
import re
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

USERNAME_RE = re.compile(r"^[A-Za-z0-9_-]{3,32}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")

__all__ = [
    "USERNAME_RE",
    "EMAIL_RE",
    "utcnow",
    "as_utc",
    "normalise_username",
    "normalise_email",
    "new_token",
    "hash_token",
    "password_problem",
    "expiry",
    "client_ip",
    "session_id_from_token",
]


def utcnow() -> datetime:
    return datetime.now(UTC)


def as_utc(value: datetime | None) -> datetime | None:
    """SQLite returns naive datetimes; treat them as UTC everywhere."""
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def normalise_username(value: str) -> str:
    return value.strip()


def normalise_email(value: str) -> str:
    return value.strip().lower()


def new_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def password_problem(password: str, min_length: int) -> str | None:
    if len(password) < min_length:
        return f"Пароль должен быть не короче {min_length} символов"
    if password.isdigit():
        return "Пароль не может состоять только из цифр"
    return None


def expiry(minutes: float) -> datetime:
    return utcnow() + timedelta(minutes=minutes)


def client_ip(request: Any) -> str | None:
    """Client IP honouring a single proxy hop (``X-Forwarded-For``)."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip() or None
    return request.client.host if request.client else None


def session_id_from_token(token: str | None, secret: str) -> str | None:
    """Extract the ``sid`` claim without raising on a bad token."""
    if not token:
        return None
    from neurocad_dev.back.security.tokens import InvalidToken, decode_access_token

    try:
        return decode_access_token(token, secret).get("sid")
    except InvalidToken:
        return None


def safe_next(path: str | None, fallback: str = "/") -> str:
    """Only same-site relative paths: blocks open redirects after OAuth."""
    candidate = (path or "").strip()
    if not candidate.startswith("/") or candidate.startswith("//") or "\\" in candidate:
        return fallback
    return candidate[:512]
