# neurocad_dev/utils/lifespan.py

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI

Startup = Callable[[FastAPI], Any]
Shutdown = Callable[[FastAPI], Any]


def get_lifespan(
    startup: Startup | None = None,
    shutdown: Shutdown | None = None,
) -> Callable[[FastAPI], Any]:
    """Build an async lifespan context manager.

    ``startup(app)`` runs before the app starts serving, ``shutdown(app)``
    right after it stops. Both may be sync functions or coroutine
    functions; ``None`` hooks are skipped.

    No side effects of its own — directory creation, DB init and logging
    are the application's business.
    """

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if startup is not None:
            await _run(startup, app)
        yield
        if shutdown is not None:
            await _run(shutdown, app)

    return lifespan


async def _run(hook: Startup | Shutdown, app: FastAPI) -> Any:
    result = hook(app)
    if hasattr(result, "__await__"):
        result = await result
    return result
