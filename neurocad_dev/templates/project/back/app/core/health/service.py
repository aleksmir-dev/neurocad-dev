from neurocad_dev import __version__

from app.utils.config import settings

from .schemas import HealthResponse


async def check_health() -> HealthResponse:
    """Public interface of the health module."""
    return HealthResponse(status="ok", env=settings.env, version=__version__)
