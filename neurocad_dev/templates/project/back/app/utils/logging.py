"""Logging: stdlib -> journald, no files. Thin re-export.

    from app.utils.logging import get_logger
    logger = get_logger(__name__)
"""

from __future__ import annotations

from neurocad_dev.utils.logging import LOG_FORMAT, get_logger, setup_logging

__all__ = ["LOG_FORMAT", "get_logger", "setup_logging"]
