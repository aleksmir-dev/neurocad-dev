import os

os.environ.setdefault("SECRET_KEY", "test-secret-key-0123456789-0123456789ab")

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.utils.routes import discover_modules  # noqa: E402

DISCOVERED = [module.name for module in discover_modules()]


def test_health() -> None:
    with TestClient(app) as client:
        response = client.get("/health")
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["status"] == "ok"
        assert body["env"] == "dev"
        assert body["version"]


def test_openapi_uses_module_prefix() -> None:
    with TestClient(app) as client:
        paths = client.get("/openapi.json").json()["paths"]
    assert "/health" in paths


def test_cors_disabled_on_localhost() -> None:
    assert not any("CORSMiddleware" in m.cls.__name__ for m in app.user_middleware)


def test_modules_are_discovered_alphabetically() -> None:
    assert DISCOVERED == sorted(DISCOVERED)
    assert "health" in DISCOVERED
    assert list(app.modules) == DISCOVERED


def test_module_prefix_equals_directory_name() -> None:
    with TestClient(app) as client:
        paths = client.get("/openapi.json").json()["paths"]
    for name in DISCOVERED:
        assert any(path == f"/{name}" or path.startswith(f"/{name}/") for path in paths), (
            f"module '{name}' has no route under /{name}"
        )
