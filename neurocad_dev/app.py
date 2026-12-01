# neurocad_dev/app.py

from __future__ import annotations

from typing import Any

from neurocad_dev.core.registry import App


def create_app(**kwargs: Any) -> App:
    """Create an :class:`App` instance, forwarding ``kwargs`` to FastAPI."""
    return App(**kwargs)
