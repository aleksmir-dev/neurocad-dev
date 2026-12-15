# neurocad_dev/front/server.py

"""Serve the bundled SPA (``neurocad_dev/front/dist``) from FastAPI.

Installed from the wheel::

    package_data.files("neurocad_dev.front", "dist/index.html")
    package_data.as_file(...)              # read a file next to the app
    static_files(...)                      # mount /assets

In a source checkout the frontend is built with ``npm run build``; when
``dist/`` is missing the app still starts and serves a small placeholder that
explains how to build it.
"""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, Response
from fastapi.staticfiles import StaticFiles

__all__ = ["active_dist", "frontend_dir", "mount_frontend", "mount_ui_entries", "SPA_INDEX"]

SPA_INDEX = "index.html"
#: где лежит сборка оболочки; `mount_frontend` записывает сюда реальный каталог,
#: чтобы экраны модулей (``SPA_INDEX`` рядом с приложением) брали тот же путь
_ACTIVE_DIST: Path | None = None


def active_dist() -> Path:
    """Каталог SPA, который реально обслуживается приложением."""
    return _ACTIVE_DIST or frontend_dir()
#: API prefixes that must never fall through to the SPA.
API_PREFIXES = ("/auth", "/profile", "/admin", "/api", "/docs", "/redoc", "/openapi.json")
#: POST-префиксы API: браузерная навигация сюда не летит, а экраны с тем же
#: адресом (например модуль «coder» живёт и в API, и в UI) должны отдавать SPA
API_WRITE_PREFIXES = ("/chat", "/coder")

_PLACEHOLDER = """<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><title>neurocad-dev</title></head>
<body style="font-family:system-ui;padding:40px;line-height:1.6">
<h1 style="font-size:20px">UI не собран</h1>
<p>Каталог <code>{path}</code> не найден. Соберите интерфейс проекта в каталог <code>ui_dist/</code>:</p>
<pre style="background:#f2f5f9;padding:12px;border-radius:8px">cd front &amp;&amp; npm install &amp;&amp; npm run build</pre>
<p>и подключайте его в <code>main.py</code>: <code>create_app(frontend="ui_dist")</code></p>
<p>API доступен: <a href="/docs">/docs</a></p>
</body></html>"""


def frontend_dir(override: str | Path | None = None) -> Path:
    """Where the SPA lives: the project's build (``create_app(frontend=...)``).

    The library ships no prebuilt UI — without an override this points at
    ``neurocad_dev/front/dist``, which only exists in a source checkout after
    ``npm run build`` there.
    """
    if override:
        return Path(override).resolve()
    return Path(__file__).resolve().parent / "dist"


def mount_ui_entries(app: FastAPI, entries: dict[str, Path]) -> None:
    """Serve plugin UI bundles at ``/ui/<name>.js`` and let the SPA load them.

    A module shipped as its own project brings a compiled screen; the library
    only has to hand the file to the browser. The SPA imports every entry from
    ``/auth/config`` at start-up, and the bundle calls ``installModule``.
    """
    if not entries:
        return
    for name, path in entries.items():
        @app.get(f"/ui/{name}.js", include_in_schema=False)
        async def _bundle(_path: Path = path) -> FileResponse:  # noqa: B008 - default binds the file
            return FileResponse(_path, media_type="text/javascript")


def mount_frontend(app: FastAPI, *, directory: str | Path | None = None) -> bool:
    """Mount static assets + SPA fallback. Returns False when not built.

    directory points at a project's own build (create_app(frontend="ui_dist"))
    — the library then serves that SPA instead of the one inside the wheel.
    """
    global _ACTIVE_DIST
    dist = frontend_dir(directory)
    _ACTIVE_DIST = dist
    index = dist / SPA_INDEX
    if not index.is_file():
        @app.get("/", include_in_schema=False)
        async def _placeholder() -> HTMLResponse:  # pragma: no cover - dev only
            return HTMLResponse(_PLACEHOLDER.format(path=dist))

        return False

    assets = dist / "assets"
    if assets.is_dir():
        app.mount("/assets", StaticFiles(directory=assets), name="assets")
    # Vite puts assets under /assets, rspack (and most webpack configs) under
    # /static — serve whichever the project's build used.
    for name in ("static",):
        directory = dist / name
        if directory.is_dir():
            app.mount(f"/{name}", StaticFiles(directory=directory), name=name)

    @app.get("/", include_in_schema=False)
    async def _index() -> FileResponse:
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    @app.get("/{full_path:path}", include_in_schema=False)
    async def _spa(request: Request, full_path: str) -> Response:
        # API/docs never fall through to the SPA (a typo must be a JSON 404,
        # not an HTML page); only browser navigations get index.html.
        first = "/" + full_path.split("/", 1)[0]
        accepts = request.headers.get("accept", "")
        # Явный запрос JSON (fetch/XHR) на API-адрес никогда не получает HTML —
        # это обещает разработчику JSON-ошибку вместо страницы. Браузерное
        # открытие (Accept: text/html) попадает сюда, только если GET не
        # ответил сам: без Catch-all иначе экран модуля по адресу API (/coder,
        # /chat) вернул бы 405 «method not allowed».
        if first in API_PREFIXES and "text/html" not in accepts:
            raise HTTPException(status_code=404, detail="Not Found")
        if first in API_WRITE_PREFIXES and full_path.count("/") > 0 and "text/html" not in accepts:
            raise HTTPException(status_code=404, detail="Not Found")
        candidate = (dist / full_path).resolve()
        if full_path and candidate.is_file() and dist in candidate.parents:
            return FileResponse(candidate)
        if "text/html" not in request.headers.get("accept", ""):
            raise HTTPException(status_code=404, detail="Not Found")
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return True
