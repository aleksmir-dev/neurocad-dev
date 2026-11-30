"""Smoke test без pytest: проверяет публичный API пакета."""

import asyncio
import os

from fastapi import APIRouter, FastAPI
from sqlalchemy import Integer, String, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

import neurocad_dev
from neurocad_dev import App, Module, Settings, __version__, create_app
from neurocad_dev.utils.crypto import Crypto, CryptoError, generate_key, is_valid_key
from neurocad_dev.utils.lifespan import get_lifespan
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

    key = "smoke-key-0123456789-0123456789ab"
    token = create_access_token("user-1", key, expires_in=60, role="admin")
    claims = decode_access_token(token, key)
    assert claims["sub"] == "user-1" and claims["role"] == "admin"

    refresh = create_token("user-1", key, token_type="refresh")
    assert decode_token(refresh, key, token_type="refresh")["type"] == "refresh"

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


def test_crypto() -> None:
    key = generate_key()
    assert is_valid_key(key)
    assert not is_valid_key("not-a-key")

    crypto = Crypto(key)
    token = crypto.encrypt("api-key-42")
    assert token != "api-key-42"
    assert crypto.decrypt(token) == "api-key-42"
    assert crypto.decrypt_or_none(None) is None
    assert crypto.decrypt_or_none("garbage") is None

    other = Crypto(generate_key())
    try:
        other.decrypt(token)
    except CryptoError:
        pass
    else:
        raise AssertionError("decrypting with another key must fail")


def test_cors() -> None:
    from neurocad_dev.utils.cors import setup_cors

    local = create_app()
    setup_cors(local, "127.0.0.1")
    assert not any("CORSMiddleware" in m.cls.__name__ for m in local.user_middleware)

    prod = create_app()
    setup_cors(prod, "example.com", extra_origins=["https://app.example.com"])
    assert any(m.cls.__name__ == "CORSMiddleware" for m in prod.user_middleware)


def test_lifespan_and_db() -> None:
    from neurocad_dev.db.base import Base, TimestampMixin
    from neurocad_dev.db.session import DB, SessionLocal, get_session

    calls: list[str] = []

    async def startup(app: FastAPI) -> None:
        calls.append("startup")

    async def shutdown(app: FastAPI) -> None:
        calls.append("shutdown")

    app = create_app(lifespan=get_lifespan(startup, shutdown))
    assert app.router.lifespan_context is not None

    async def main() -> None:
        async with app.router.lifespan_context(app):
            assert calls == ["startup"]
        assert calls == ["startup", "shutdown"]

        async with SessionLocal() as session:
            assert isinstance(session, AsyncSession)
            assert (await session.execute(text("SELECT 1"))).scalar_one() == 1

        gen = get_session()
        session = await gen.__anext__()
        assert isinstance(session, AsyncSession)
        try:
            await gen.__anext__()
        except StopAsyncIteration:
            pass

        assert DB is not None

        class Note(TimestampMixin, Base):
            __tablename__ = "smoke_notes"
            id: Mapped[int] = mapped_column(Integer, primary_key=True)
            value: Mapped[str | None] = mapped_column(String(32))

        assert "created_at" in Note.__table__.c
        assert "updated_at" in Note.__table__.c

    asyncio.run(main())


if __name__ == "__main__":
    test_app()
    test_settings()
    test_security()
    test_logging()
    test_crypto()
    test_cors()
    test_lifespan_and_db()
    print("smoke_test: OK")
