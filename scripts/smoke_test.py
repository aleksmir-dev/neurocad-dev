# scripts/smoke_test.py

"""Smoke test без pytest: проверяет публичный API пакета."""

import asyncio
import os
import sys
import tempfile
from pathlib import Path

from fastapi import APIRouter, Depends, FastAPI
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

# версия в __version__ должна совпадать с pyproject.toml (не хардкодим — чтобы
# бамп версии не ломал CI)
import re as _re

_PYPROJECT = Path(__file__).resolve().parent.parent / "pyproject.toml"
if _PYPROJECT.is_file():
    _m = _re.search(r'^version\s*=\s*"([^"]+)"', _PYPROJECT.read_text(encoding="utf-8"), _re.M)
    assert _m, "pyproject.toml: нет version"
    assert __version__ == _m.group(1), f"__version__ {__version__} != pyproject {_m.group(1)}"
assert __version__ and _re.match(r"^\d+\.\d+\.\d+", __version__), f"версия не по semver: {__version__}"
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


def _make_app_tree(tmpdir: str) -> str:
    """Create an importable fake project package with two modules, one broken."""
    root = Path(tmpdir)
    pkg = root / "fakecore"
    pkg.mkdir()
    (pkg / "__init__.py").write_text("")
    for name in ("zzz", "aaa"):
        module = pkg / name
        module.mkdir()
        (module / "__init__.py").write_text(
            "from fastapi import APIRouter\n"
            f"router = APIRouter(prefix='/{name}')\n"
            f"router.get('')(lambda: {{'module': '{name}'}})\n"
        )
    (pkg / "_private").mkdir()  # skipped: prefix "_"
    sys.path.insert(0, str(root))
    return "fakecore"


def test_dependencies_and_errors() -> None:
    from fastapi.testclient import TestClient

    from neurocad_dev.core.dependencies import BearerAuth, CurrentUser
    from neurocad_dev.core.errors import ConflictError, register_exception_handlers

    key = "deps-key-0123456789-0123456789abc"
    auth = BearerAuth(key)
    users_router = APIRouter()

    @users_router.get("/me")
    async def me(user: CurrentUser = Depends(auth.require)) -> dict[str, str]:
        return {"sub": user.subject}

    @users_router.get("/whoami")
    async def whoami(user: CurrentUser | None = Depends(auth.optional)) -> dict[str, bool]:
        return {"authenticated": user is not None}

    router = APIRouter(prefix="/x")
    router.get("/boom")(lambda: _raise(ConflictError("taken", details={"id": 1})))

    app = create_app()
    app.include_router(users_router, prefix="/u")
    app.include_router(router)
    register_exception_handlers(app)

    client = TestClient(app)
    assert client.get("/u/me").status_code == 401
    assert client.get("/u/me", headers={"Authorization": f"Bearer {create_access_token('u1', key, 60)}"}).json() == {"sub": "u1"}
    assert client.get("/u/me", headers={"Authorization": "Bearer garbage"}).status_code == 401
    # a refresh token is not an access token
    refresh = create_token("u1", key, token_type="refresh")
    assert client.get("/u/me", headers={"Authorization": f"Bearer {refresh}"}).status_code == 401

    assert client.get("/u/whoami").json() == {"authenticated": False}

    r = client.get("/x/boom")
    assert r.status_code == 409 and r.json() == {"detail": "taken", "details": {"id": 1}}


def _raise(exc: Exception) -> None:
    raise exc


def test_discovery() -> None:
    from neurocad_dev.core.discovery import discover_modules, iter_module_names, load_module

    with tempfile.TemporaryDirectory() as tmp:
        package = _make_app_tree(tmp)
        try:
            names = [name for name, _ in iter_module_names(package)]
            assert names == ["aaa", "zzz"], names  # sorted, "_private" skipped

            modules = discover_modules(package)
            assert [m.name for m in modules] == ["aaa", "zzz"]
            assert modules[0].router.prefix == "/aaa"

            assert load_module(package, "zzz").name == "zzz"
        finally:
            sys.path.remove(tmp)

        # A module without __init__.py is a normal module: <folder>/module.py.
        loose = Path(tmp) / "loosepkg"
        loose.mkdir()
        (loose / "__init__.py").write_text("")
        (loose / "users").mkdir()
        (loose / "users" / "module.py").write_text(
            "from fastapi import APIRouter\n\nrouter = APIRouter(prefix='/users')\n"
            "TITLE = 'Users'\n"
            "from .helpers import VALUE\n"
        )
        (loose / "users" / "helpers.py").write_text("VALUE = 42\n")
        (loose / "notes").mkdir()  # folder without module code: skipped, not fatal
        (loose / "notes" / "readme.py.bak").write_text("")
        (loose / "my-module").mkdir()  # not an identifier: cannot be a module
        (loose / "my-module" / "module.py").write_text("router = 1\n")
        sys.path.insert(0, tmp)
        try:
            found = [m.name for m in discover_modules("loosepkg")]
            assert found == ["users"], found
            module = load_module("loosepkg", "users")
            assert module.router.prefix == "/users"
            assert module.document and module.document.VALUE == 42  # relative import worked
        finally:
            sys.path.remove(tmp)

        # A stray __init__.py next to module.py: explain the fix, do not crash mysteriously.
        stray = Path(tmp) / "straypkg"
        stray.mkdir()
        (stray / "__init__.py").write_text("")
        (stray / "orders").mkdir()
        (stray / "orders" / "__init__.py").write_text("")  # `touch` reflex
        (stray / "orders" / "module.py").write_text(
            "from fastapi import APIRouter\n\nrouter = APIRouter(prefix='/orders')\n"
        )
        sys.path.insert(0, tmp)
        try:
            try:
                discover_modules("straypkg")
            except ImportError as exc:
                assert "remove orders/__init__.py" in str(exc), exc
            else:
                raise AssertionError("an empty __init__.py next to module.py must be explained")
        finally:
            sys.path.remove(tmp)

        # route.py importing "from .module import router" must not re-run module.py:
        # the second run would build a second router and register the provider twice.
        split = Path(tmp) / "splitpkg"
        (split / "orders").mkdir(parents=True)
        (split / "__init__.py").write_text("")
        (split / "orders" / "module.py").write_text(
            "from fastapi import APIRouter\n\n"
            "router = APIRouter(prefix='/orders')\n\n"
            "from . import route  # noqa: E402,F401\n"
        )
        (split / "orders" / "route.py").write_text(
            "from .module import router\n\n\n"
            "@router.get('/ping')\n"
            "def ping() -> dict[str, bool]:\n"
            "    return {'ok': True}\n"
        )
        sys.path.insert(0, tmp)
        try:
            split_module = load_module("splitpkg", "orders")
            # loading the same module twice must return the very same object —
            # the catalogue does it after create_app, and a second execution
            # would re-register providers and rebuild the router
            again = load_module("splitpkg", "orders")
            assert again.document is split_module.document, "module.py executed twice"
            assert again.router is split_module.router, "a second router was built"

            paths = [r.path for r in split_module.router.routes]
            assert paths == ["/orders/ping"], f"routes registered by route.py are lost: {paths}"
            aliased = sys.modules.get("splitpkg.orders.module")
            assert aliased is split_module.document, "module.py ran twice (two objects in sys.modules)"
        finally:
            sys.path.remove(tmp)
            sys.modules.pop("splitpkg.orders", None)
            sys.modules.pop("splitpkg.orders.module", None)
            sys.modules.pop("splitpkg.orders.route", None)

        # A static route declared after a parameterised one is unreachable: warn.
        from fastapi import APIRouter

        from neurocad_dev.core.module import Module
        from neurocad_dev.core.registry import _covers, _shadowed_routes

        assert _covers("/orders/{order_id}", "/orders/summary")
        assert not _covers("/orders/{order_id}", "/orders/a/b")
        router = APIRouter(prefix="/orders")

        @router.get("/{order_id}")
        def _one(order_id: int) -> dict[str, int]:
            return {"id": order_id}

        @router.get("/summary")
        def _summary() -> dict[str, int]:
            return {}

        class _Bare:
            class router:  # noqa: N801 - minimal stand-in for the app
                routes: list[object] = []

        shadowed = _shadowed_routes(_Bare(), Module(name="orders", router=router))
        assert shadowed == [("/orders/summary", "/orders/{order_id}", "GET")], shadowed

        good = APIRouter(prefix="/ok")

        @good.get("/summary")
        def _ok_summary() -> dict[str, int]:
            return {}

        @good.get("/{order_id}")
        def _ok_one(order_id: int) -> dict[str, int]:
            return {"id": order_id}

        assert _shadowed_routes(_Bare(), Module(name="ok", router=good)) == [], "static first is fine"

        # A folder without router in __init__.py still fails fast at load time.
        bad = Path(tmp) / "badpkg"
        bad.mkdir()
        (bad / "__init__.py").write_text("")
        (bad / "nomodule").mkdir()
        (bad / "nomodule" / "__init__.py").write_text("")
        sys.path.insert(0, tmp)
        try:
            try:
                discover_modules("badpkg")
            except AttributeError as exc:
                assert "router" in str(exc), exc
            else:
                raise AssertionError("a module without router must fail fast")
        finally:
            sys.path.remove(tmp)

        try:
            discover_modules("definitely_not_a_package")
        except ModuleNotFoundError:
            pass
        else:
            raise AssertionError("unknown module root must raise ModuleNotFoundError")


if __name__ == "__main__":
    test_app()
    test_settings()
    test_security()
    test_logging()
    test_crypto()
    test_cors()
    test_lifespan_and_db()
    test_dependencies_and_errors()
    test_discovery()
    print("smoke_test: OK")
