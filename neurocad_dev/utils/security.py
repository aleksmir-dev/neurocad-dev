# neurocad_dev/utils/security.py

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

import jwt

__all__ = [
    "ALGORITHM",
    "hash_password",
    "verify_password",
    "create_access_token",
    "create_access_token_expires_in",
    "decode_token",
    "create_token",
    "decode_access_token",
]

ALGORITHM = "HS256"


def _pwd_digest(salt: bytes, password: str) -> bytes:
    return hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=32,
    )


def hash_password(password: str) -> str:
    """Hash a password with scrypt. Format: ``scrypt$<salt_hex>$<hash_hex>``."""
    salt = secrets.token_bytes(16)
    digest = _pwd_digest(salt, password)
    return f"scrypt${salt.hex()}${digest.hex()}"


def verify_password(password: str, hashed: str) -> bool:
    """Verify a password against :func:`hash_password` output."""
    try:
        algorithm, salt_hex, digest_hex = hashed.split("$")
        if algorithm != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
    except (ValueError, AttributeError):
        return False
    return hmac.compare_digest(_pwd_digest(salt, password), expected)


def create_access_token_expires_in(
    subject: str,
    secret_key: str,
    expires_delta: timedelta = timedelta(minutes=30),
    *,
    algorithm: str = ALGORITHM,
    token_type: str | None = "access",
    **claims: Any,
) -> str:
    """Create a signed JWT with ``sub`` and ``exp``, plus extra claims.

    ``token_type`` is written to the ``type`` claim (``"access"`` by default,
    ``None`` omits it) — :class:`neurocad_dev.core.dependencies.BearerAuth`
    checks it to reject refresh tokens on protected endpoints.
    """
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        **claims,
        "sub": subject,
        "iat": now,
        "exp": now + expires_delta,
    }
    if token_type is not None:
        payload["type"] = token_type
    return jwt.encode(payload, secret_key, algorithm=algorithm)


def create_access_token(
    subject: str,
    secret_key: str,
    expires_in: int = 1800,
    *,
    algorithm: str = ALGORITHM,
    **claims: Any,
) -> str:
    """Create a signed access JWT (``type="access"``), TTL in seconds."""
    return create_access_token_expires_in(
        subject,
        secret_key,
        timedelta(seconds=expires_in),
        algorithm=algorithm,
        token_type="access",
        **claims,
    )


def create_token(
    subject: str,
    secret_key: str,
    token_type: Literal["access", "refresh"] = "access",
    expires_in: int = 1800,
    **claims: Any,
) -> str:
    """Create a signed JWT tagged with ``type`` (access/refresh), TTL in seconds."""
    return create_access_token_expires_in(
        subject,
        secret_key,
        timedelta(seconds=expires_in),
        token_type=token_type,
        **claims,
    )


def decode_access_token(
    token: str,
    secret_key: str,
    *,
    algorithm: str | None = None,
    **options: Any,
) -> dict[str, Any]:
    """Decode and validate a JWT. Raises ``jwt.InvalidTokenError`` on failure.

    Algorithms are restricted to the one used for signing (no ``none``/confusion).
    """
    allowed = [ALGORITHM] if algorithm is None else [algorithm]
    return jwt.decode(token, secret_key, algorithms=allowed, **options)


def decode_token(
    token: str,
    secret_key: str,
    token_type: Literal["access", "refresh"] | None = None,
    *,
    algorithm: str | None = None,
    **options: Any,
) -> dict[str, Any]:
    """Decode a JWT and optionally require its ``type`` claim."""
    payload = decode_access_token(token, secret_key, algorithm=algorithm, **options)
    if token_type is not None and payload.get("type") != token_type:
        raise jwt.InvalidTokenError(f"Expected token of type '{token_type}'")
    return payload
