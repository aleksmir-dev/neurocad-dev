from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str = Field(description="'ok' or 'degraded'")
    env: str
    version: str
