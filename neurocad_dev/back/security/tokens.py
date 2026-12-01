# neurocad_dev/back/security/tokens.py

"""JWT access tokens with a ``sid`` claim bound to a server-side session.

Why a session id inside the token: logout / password change / admin block can
invalidate the token immediately, without waiting for ``exp``. The JWT itself
stays a plain, stateless signed payload — we only add one extra lookup.

    payload = {"sub": "<user id>", "sid": "<session id>", "type": "access",
               "iat": ..., "exp": ...}
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import jwt

from neurocad_dev.back.security.config import ALGORITHM

__all__ = ["create_access_token", "decode_access_token", "InvalidToken", "ALGORITHM"]


class InvalidToken(Exception):
    """Signature, expiry or claim check failed."""


def create_access_token(
    subject: str,
    secret: str,
    *,
    sid: str,
    expires_in: int = 3600,
    extra: dict[str, Any] | None = None,
) -> str:
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": str(subject),
        "sid": sid,
        "type": "access",
        "iat": now,
        "exp": now + timedelta(seconds=expires_in),
    }
    if extra:
        payload.update(extra)
    return jwt.encode(payload, secret, algorithm=ALGORITHM)


def decode_access_token(token: str, secret: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=[ALGORITHM],
            options={"require": ["exp", "sub", "type"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise InvalidToken("token expired") from exc
    except jwt.InvalidTokenError as exc:
        raise InvalidToken("invalid token") from exc
    if payload.get("type") != "access":
        raise InvalidToken("wrong token type")
    return payload
