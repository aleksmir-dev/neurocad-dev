from fastapi import APIRouter

from .schemas import HealthResponse
from .service import check_health

router = APIRouter(prefix="/health", tags=["health"])


@router.get("", response_model=HealthResponse)
async def health() -> HealthResponse:
    """Liveness + readiness summary."""
    return await check_health()
