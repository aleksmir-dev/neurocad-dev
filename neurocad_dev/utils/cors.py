# neurocad_dev/utils/cors.py

from __future__ import annotations

from collections.abc import Sequence

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

LOCAL_HOSTS: frozenset[str] = frozenset({"127.0.0.1", "localhost", "::1"})


def is_local(host: str) -> bool:
    """True when ``host`` points at the local machine."""
    return host in LOCAL_HOSTS


def setup_cors(
    app: FastAPI,
    host: str,
    extra_origins: Sequence[str] = (),
) -> None:
    """Add CORSMiddleware for production; skip it entirely on local dev.

    On localhost the front and the back share an origin, so CORS is
    unnecessary — and ``allow_credentials=True`` would break websocket
    handshakes. In production a wildcard is illegal with credentials,
    so every origin must be listed explicitly.

    ``extra_origins`` is appended to ``https://<host>`` and
    ``https://www.<host>``.
    """
    if is_local(host):
        return

    origins = [f"https://{host}", f"https://www.{host}", *extra_origins]

    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
