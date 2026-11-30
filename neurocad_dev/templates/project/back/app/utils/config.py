"""Application settings.

Infrastructure + secrets + feature flags only. Business rules live in
code or the database; `.env` merely overrides.

Plain `KEY=value` file, never committed. `.env.example` is the docs.
"""

from __future__ import annotations

from neurocad_dev import Settings


class AppSettings(Settings):
    # Application
    APP_TITLE: str = "{{project_title}}"
    APP_HOST: str = "127.0.0.1"
    APP_PORT: int = 8000
    DEBUG: bool = True

    # Databases (async drivers only)
    DATABASE_URL: str = "sqlite+aiosqlite:///./data/app.db"
    MYSQL_URL: str = ""

    # Security
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24


settings = AppSettings()
