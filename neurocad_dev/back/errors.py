# neurocad_dev/back/errors.py

"""Errors of the built-in layer — each maps to an HTTP status and a code.

The JSON shape is ``{"detail": {"message": ..., "code": ...}}`` so the UI can
translate messages without parsing human text.
"""

from __future__ import annotations

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse

__all__ = [
    "AuthError",
    "ValidationFailed",
    "InvalidCredentials",
    "NotAuthenticated",
    "ForbiddenAction",
    "NotFound",
    "Conflict",
    "RateLimited",
    "CaptchaFailed",
    "SmtpNotConfigured",
    "register_handlers",
]


class AuthError(Exception):
    status_code: int = status.HTTP_400_BAD_REQUEST
    code: str = "error"

    def __init__(self, message: str = "", *, code: str | None = None) -> None:
        super().__init__(message)
        self.message = message or self.__class__.__name__
        if code:
            self.code = code


class ValidationFailed(AuthError):
    status_code = 422
    code = "validation_failed"


class InvalidCredentials(AuthError):
    status_code = 401
    code = "invalid_credentials"


class NotAuthenticated(AuthError):
    status_code = 401
    code = "not_authenticated"


class ForbiddenAction(AuthError):
    status_code = 403
    code = "forbidden"


class NotFound(AuthError):
    status_code = 404
    code = "not_found"


class Conflict(AuthError):
    status_code = 409
    code = "conflict"


class RateLimited(AuthError):
    status_code = 429
    code = "rate_limited"


class CaptchaFailed(AuthError):
    status_code = 400
    code = "captcha_failed"


class SmtpNotConfigured(AuthError):
    status_code = 503
    code = "smtp_not_configured"


async def _handler(request: Request, exc: AuthError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": {"message": exc.message, "code": exc.code}},
    )


def register_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AuthError, _handler)
