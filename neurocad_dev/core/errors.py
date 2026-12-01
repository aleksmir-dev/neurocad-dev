# neurocad_dev/core/errors.py

"""Application errors and their HTTP mapping.

Raise :class:`AppError` subclasses from services; :func:`register_exception_handlers`
turns them into JSON ``{"detail": ..., "details": ...}`` responses.

    from neurocad_dev.core.errors import ConflictError, register_exception_handlers

    def create_user(...):
        if exists:
            raise ConflictError("email already registered")

    app = create_app()
    register_exception_handlers(app)
"""

from __future__ import annotations

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse

__all__ = [
    "AppError",
    "BadRequestError",
    "NotFoundError",
    "ConflictError",
    "ForbiddenError",
    "app_error_handler",
    "register_exception_handlers",
]


class AppError(Exception):
    """Base class for expected application errors."""

    status_code: int = status.HTTP_400_BAD_REQUEST

    def __init__(self, message: str = "", *, details: object = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details


class BadRequestError(AppError):
    status_code = status.HTTP_400_BAD_REQUEST


class NotFoundError(AppError):
    status_code = status.HTTP_404_NOT_FOUND


class ConflictError(AppError):
    status_code = status.HTTP_409_CONFLICT


class ForbiddenError(AppError):
    status_code = status.HTTP_403_FORBIDDEN


async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
    body: dict = {"detail": exc.message or exc.__class__.__name__}
    if exc.details is not None:
        body["details"] = exc.details
    return JSONResponse(status_code=exc.status_code, content=body)


def register_exception_handlers(app: FastAPI) -> None:
    """Map :class:`AppError` and its subclasses to JSON responses."""
    app.add_exception_handler(AppError, app_error_handler)
