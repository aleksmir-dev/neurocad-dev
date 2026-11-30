"""Security helpers: passwords and JWT, on top of `neurocad_dev`."""

from __future__ import annotations

from dataclasses import dataclass

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer

from neurocad_dev.utils.security import (
    create_access_token,
    create_token,
    decode_token,
    hash_password,
    verify_password,
)

from app.utils.config import settings

__all__ = [
    "hash_password",
    "verify_password",
    "create_access_token",
    "create_token",
    "decode_token",
    "CurrentUser",
    "oauth2_scheme",
    "get_current_user",
    "require_user",
]


oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)


@dataclass(frozen=True)
class CurrentUser:
    subject: str
    payload: dict


def _decode(token: str) -> dict:
    try:
        return decode_token(token, settings.secret_key, token_type="access")
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


def get_current_user(token: str | None = Depends(oauth2_scheme)) -> CurrentUser | None:
    """Current user for optional authentication."""
    if not token:
        return None
    payload = _decode(token)
    return CurrentUser(subject=str(payload.get("sub", "")), payload=payload)


def require_user(user: CurrentUser | None = Depends(get_current_user)) -> CurrentUser:
    """Dependency for endpoints that require authentication."""
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user
