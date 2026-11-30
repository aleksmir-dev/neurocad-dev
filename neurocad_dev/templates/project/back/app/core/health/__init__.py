"""Health-check module. Public interface: `router` (`service.check_health`)."""

from .router import router

__all__ = ["router"]
