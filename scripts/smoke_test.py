"""Smoke test без pytest: проверяет публичный API пакета."""

import os

from fastapi import APIRouter, FastAPI

import neurocad_dev
from neurocad_dev import App, Module, Settings, __version__, create_app
from neurocad_dev.utils.logging import get_logger, setup_logging
from neurocad_dev.utils.security import (
    create_access_token,
    create_token,
    decode_access_token,
    decode_token,
    hash_password,
    verify_password,
)

assert __version__ == "0.1.0"
assert set(neurocad_dev.__all__) == {"create_app", "App", "Module", "Settings", "__version__"}
assert not hasattr(neurocad_dev, "FastAPI"), "FastAPI не должен реэкспортироваться"


def test_app() -> None:
    app = create_app(title="Smoke", version="0.0.1")
    assert isinstance(app, App) and isinstance(app, FastAPI)
    assert app.title == "Smoke"

    router = APIRouter()

    @router.get("/ping")
    def ping() -> dict[str, str]:
        return {"ping": "pong"}

    module = Module(name="ping", router=router, prefix="/api")
    app.include_module(module)

    assert list(app.modules) == ["ping"]
    assert app.modules is not app.modules  # защитная копия

    try:
        app.include_module(module)
    except ValueError as exc:
        assert "ping" in str(exc)
    else:
        raise AssertionError("duplicate module must raise ValueError")


def test_settings() -> None:
    os.environ["SECRET_KEY"] = "smoke-secret"
    os.environ["UNRELATED_VAR"] = "ignored"
    try:
        s = Settings()
        assert s.env == "dev" and s.secret_key == "smoke-secret"
    finally:
        del os.environ["SECRET_KEY"], os.environ["UNRELATED_VAR"]


def test_security() -> None:
    hashed = hash_password("s3cret")
    assert hashed.startswith("scrypt$")
    assert verify_password("s3cret", hashed)
    assert not verify_password("wrong", hashed)
    assert not verify_password("s3cret", "garbage")

    token = create_access_token("user-1", "smoke-key-0123456789-0123456789ab", expires_in=60, role="admin")
    claims = decode_access_token(token, "smoke-key-0123456789-0123456789ab")
    assert claims["sub"] == "user-1" and claims["role"] == "admin"

    refresh = create_token("user-1", "smoke-key-0123456789-0123456789ab", token_type="refresh")
    assert decode_token(refresh, "smoke-key-0123456789-0123456789ab", token_type="refresh")["type"] == "refresh"

    import jwt

    for bad in (decode_token, decode_access_token):
        try:
            bad(token, "other-key-0123456789-0123456789abc")
        except jwt.InvalidTokenError:
            pass
        else:
            raise AssertionError("token signed with another key must fail")


def test_logging() -> None:
    setup_logging()
    setup_logging()  # идемпотентно
    assert get_logger("smoke").name == "neurocad_dev.smoke"


if __name__ == "__main__":
    test_app()
    test_settings()
    test_security()
    test_logging()
    print("smoke_test: OK")
