# neurocad_dev/core/dependencies.py

"""JWT dependencies: authenticate a request and expose the token claims.

The app supplies the secret (it comes from settings), so the dependency is
built per application::

    from neurocad_dev.core.dependencies import BearerAuth, CurrentUser

    auth = BearerAuth(settings.secret_key)

    @router.get("/me")
    async def me(user: CurrentUser = Depends(auth.require)):
        return {"sub": user.subject}

    r = APIRouter()
    r.get("/feed")(feed)          # user = Depends(auth.optional) -> CurrentUser | None

``require`` answers 401 on a missing, invalid or expired token (and on a
wrong ``type`` claim); ``optional`` returns ``None`` instead.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer

from neurocad_dev.utils.security import decode_token

__all__ = ["BearerAuth", "CurrentUser", "oauth2_scheme", "UNAUTHORIZED_HEADERS"]

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)

UNAUTHORIZED_HEADERS: dict[str, str] = {"WWW-Authenticate": "Bearer"}


@dataclass(frozen=True)
class CurrentUser:
    """Authenticated principal derived from the JWT claims."""

    subject: str
    payload: Mapping[str, Any]


class BearerAuth:
    """Bearer/JWT authentication bound to one secret and one token type.

    Parameters
    ----------
    secret_key:
        HMAC key used to verify the signature (``settings.secret_key``).
    token_type:
        Required ``type`` claim (``"access"`` by default). Pass ``None`` to
        accept any token type.
    """

    def __init__(self, secret_key: str, *, token_type: str | None = "access") -> None:
        self.secret_key = secret_key
        self.token_type = token_type

    def _decode(self, token: str | None) -> CurrentUser | None:
        if not token:
            return None
        try:
            payload = decode_token(token, self.secret_key, token_type=self.token_type)
        except jwt.InvalidTokenError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired token",
                headers=UNAUTHORIZED_HEADERS,
            ) from exc
        return CurrentUser(subject=str(payload.get("sub", "")), payload=payload)

    # Stable function objects per instance, so FastAPI's dependency cache works.
    def __call__(self, token: str | None = Depends(oauth2_scheme)) -> CurrentUser | None:
        """Optional authentication: dependency returning ``CurrentUser | None``."""
        return self._decode(token)

    @property
    def optional(self) -> Any:
        """Dependency: ``CurrentUser | None``, ``None`` when anonymous."""
        return self

    @property
    def require(self) -> Any:
        """Dependency: ``CurrentUser``; raises 401 when anonymous."""
        auth = self

        def require_dependency(user: CurrentUser | None = Depends(auth)) -> CurrentUser:
            if user is None:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Not authenticated",
                    headers=UNAUTHORIZED_HEADERS,
                )
            return user

        return require_dependency
