"""Application entry point.

`create_app()` + lifespan (logging, optional MySQL, engine dispose) +
automatic module registration from `app/core/` via `utils/routes.py`.

Run from `back/`::

    uvicorn app.main:app --reload
"""

from __future__ import annotations

from fastapi import FastAPI

from neurocad_dev import create_app
from neurocad_dev.db.mysql import close_mysql, init_mysql
from neurocad_dev.utils.cors import setup_cors
from neurocad_dev.utils.lifespan import get_lifespan

from app.utils import db
from app.utils.config import settings
from app.utils.exceptions import register_exception_handlers
from app.utils.logging import get_logger, setup_logging
from app.utils.routes import setup_routes

logger = get_logger(__name__)


async def startup(app: FastAPI) -> None:
    setup_logging()
    logger.info(
        "Starting %s on %s:%s", settings.APP_TITLE, settings.APP_HOST, settings.APP_PORT
    )
    if settings.MYSQL_URL:
        await init_mysql(settings.MYSQL_URL)
        logger.info("MySQL connected")


async def shutdown(app: FastAPI) -> None:
    await db.dispose_engine()
    await close_mysql()
    logger.info("Shutdown complete")


app = create_app(
    title=settings.APP_TITLE,
    debug=settings.DEBUG,
    lifespan=get_lifespan(startup, shutdown),
)

setup_cors(app, host=settings.APP_HOST)
register_exception_handlers(app)
setup_routes(app)
