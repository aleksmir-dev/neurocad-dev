# scripts/smoke_providers.py

"""Smoke test: a custom auth method registered by a project module.

A real server runs a project whose module registers its own provider on import
— no library file is touched. Checks that the provider shows up on the login
page, signs users in, links to an existing account by e-mail, refuses wrong
credentials and disappears when it reports itself disabled.
"""

from __future__ import annotations

import asyncio
import os
import sys
import tempfile
import textwrap
import threading

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

import httpx  # noqa: E402
import uvicorn  # noqa: E402

from neurocad_dev.back import create_app  # noqa: E402
from neurocad_dev.back.auth.providers import get_registry  # noqa: E402

APP_PORT = 8794


def check(condition: bool, message: str) -> None:
    if not condition:
        raise SystemExit(f"FAIL: {message}")
    print(f"  ok  {message}")


def build_project(workdir: str) -> None:
    """A project module that registers a provider when imported."""
    core = os.path.join(workdir, "app", "core")
    os.makedirs(os.path.join(core, "intranet"), exist_ok=True)
    with open(os.path.join(workdir, "app", "__init__.py"), "w", encoding="utf-8") as fh:
        fh.write("")
    with open(os.path.join(core, "__init__.py"), "w", encoding="utf-8") as fh:
        fh.write("")
    with open(os.path.join(core, "intranet", "module.py"), "w", encoding="utf-8") as fh:
        fh.write(textwrap.dedent('''
            """Intranet login: registered on import, no library file edited."""
            from fastapi import APIRouter

            from neurocad_dev.back.auth.providers import AuthIdentity, AuthProvider, register_provider

            router = APIRouter(prefix="/intranet")

            USERS = {"petrov": ("petrov@corp.ru", "Пётр Петров")}


            class IntranetProvider(AuthProvider):
                name = "intranet"
                title = "Корпоративный вход"
                description = "Логин и пароль домена"
                kind = "password"
                fields = [
                    {"name": "login", "label": "Доменный логин"},
                    {"name": "password", "label": "Пароль", "type": "password"},
                ]
                priority = 10

                def enabled(self) -> bool:
                    return True

                async def authenticate(self, context, payload):
                    login = str(payload.get("login") or "").strip().lower()
                    password = str(payload.get("password") or "")
                    if login not in USERS or password != "secret-" + login:
                        return None
                    email, name = USERS[login]
                    return AuthIdentity(subject=login, email=email, display_name=name)

                async def after_login(self, user, identity, session):
                    """Mirror the account: the hook must run inside the login transaction."""
                    from sqlalchemy import text

                    await session.execute(
                        text("create table if not exists audit_login (user_id integer, subject text)")
                    )
                    await session.execute(
                        text("insert into audit_login (user_id, subject) values (:u, :s)"),
                        {"u": user.id, "s": identity.subject},
                    )


            # no idempotency guard: registering twice must be harmless now
            register_provider(IntranetProvider())

            # a route inside the module: it must reach the application
            @router.get("/whoami")
            async def whoami() -> dict[str, str]:
                return {"module": "intranet"}
        ''')
    )


async def main() -> None:
    workdir = tempfile.mkdtemp(prefix="nc-provider-")
    os.chdir(workdir)
    build_project(workdir)
    sys.path.insert(0, workdir)
    with open(".env", "w", encoding="utf-8") as env:
        env.write(
            "SECRET_KEY=provider-test-secret-0123456789\n"
            f"DATABASE_URL=sqlite+aiosqlite:///{workdir}/app.db\n"
            "AUTH_CAPTCHA=none\n"
            "AUTH_LOGIN_RATE_LIMIT=1000\n"
            "SUPERADMIN_EMAIL=root@example.com\n"
            "SUPERADMIN_PASSWORD=root-password-123\n"
        )

    app = create_app(auto_discover="app.core")
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=APP_PORT, log_level="warning"))
    threading.Thread(target=server.run, daemon=True).start()
    base = f"http://127.0.0.1:{APP_PORT}"
    for _ in range(100):
        try:
            async with httpx.AsyncClient() as probe:
                await probe.get(base + "/api/auth/config")
            break
        except httpx.HTTPError:
            await asyncio.sleep(0.1)

    async with httpx.AsyncClient(base_url=base, timeout=10) as client:
        print("1. the module registered the provider on import")
        check(get_registry().get("intranet") is not None, "provider is in the registry")

        config = (await client.get("/api/auth/config")).json()
        methods = {m["name"]: m for m in config["providers"]}
        check("intranet" in methods, "the login page is told about it")
        check(methods["intranet"]["kind"] == "password", "it is a form-based method")
        check(
            [f["name"] for f in methods["intranet"]["fields"]] == ["login", "password"],
            "its fields come from the provider",
        )

        print("2. signing in through the provider")
        response = await client.post(
            "/api/auth/providers/intranet/login",
            json={"payload": {"login": "Petrov", "password": "secret-petrov"}},
        )
        check(response.status_code == 200, "credentials accepted (login is case-insensitive)")
        check("nc_session" in response.cookies, "a session cookie was issued")
        me = (await client.get("/api/auth/me")).json()
        check(me["email"] == "petrov@corp.ru", "the account was created from the identity")
        check(me["is_verified"] is True, "identity from the provider counts as verified")
        check(me["profile"]["display_name"] == "Пётр Петров", "display name comes from the provider")
        check([i["provider"] for i in me["identities"]] == ["intranet"], "the identity is linked")
        await client.post("/api/auth/logout")

        print("3. wrong credentials and unknown methods")
        bad = await client.post(
            "/api/auth/providers/intranet/login", json={"payload": {"login": "petrov", "password": "nope"}}
        )
        check(bad.status_code == 401, "wrong password -> 401")
        check("nc_session" not in bad.cookies, "no session on failure")
        unknown = await client.post("/api/auth/providers/nope/login", json={"payload": {}})
        check(unknown.status_code == 404, f"unknown provider -> 404 (got {unknown.status_code}: {unknown.text[:120]})")

        print("4. second login reuses the same account")
        again = await client.post(
            "/api/auth/providers/intranet/login",
            json={"payload": {"login": "petrov", "password": "secret-petrov"}},
        )
        check(again.status_code == 200 and (await client.get("/api/auth/me")).json()["id"] == me["id"],
              "same user, no duplicate")
        await client.post("/api/auth/logout")

        print("5. an existing account with the same e-mail is linked, not duplicated")
        root = httpx.AsyncClient(base_url=base, timeout=10)
        await root.post("/api/auth/login", json={"identifier": "root@example.com", "password": "root-password-123"})
        created = await root.post(
            "/api/admin/users",
            json={"email": "ivanov@corp.ru", "username": "ivanov", "password": "ivan-password-123", "role": "user"},
        )
        check(created.status_code == 201, "an ordinary account exists")
        # the provider knows this e-mail; simulate it through a registry swap
        provider = get_registry().get("intranet")
        async def authenticate(context, payload):  # noqa: ANN001
            from neurocad_dev.back.auth.providers import AuthIdentity

            return AuthIdentity(subject="ivanov", email="ivanov@corp.ru", display_name="Иванов")

        provider.authenticate = authenticate  # type: ignore[method-assign]
        linked = await client.post(
            "/api/auth/providers/intranet/login", json={"payload": {"login": "ivanov", "password": "x"}}
        )
        check(linked.status_code == 200, "signed in")
        me = (await client.get("/api/auth/me")).json()
        check(me["username"] == "ivanov", "the existing account is used")
        check([i["provider"] for i in me["identities"]] == ["intranet"], "and linked to the provider")
        await client.post("/api/auth/logout")
        await root.aclose()

        print("6. the module's own route is reachable (no manual re-include)")
        whoami = await client.get("/intranet/whoami")
        check(whoami.status_code == 200 and whoami.json() == {"module": "intranet"}, "GET /intranet/whoami")

        print("7. after_login ran, in the same transaction as the account")
        import sqlite3

        connection = sqlite3.connect(os.path.join(workdir, "app.db"))
        try:
            rows = connection.execute("select user_id, subject from audit_login order by user_id").fetchall()
        finally:
            connection.close()
        check(len(rows) >= 1, f"the provider wrote its own row: {rows}")
        check(all(subject in {"petrov", "ivanov"} for _uid, subject in rows), "rows carry the subject")

        print("8. a disabled provider disappears from the login page")
        provider.enabled = lambda: False  # type: ignore[method-assign]
        config = (await client.get("/api/auth/config")).json()
        check(all(m["name"] != "intranet" for m in config["providers"]), "not listed")
        disabled = await client.post(
            "/api/auth/providers/intranet/login", json={"payload": {"login": "petrov", "password": "secret-petrov"}}
        )
        check(disabled.status_code == 404, "and cannot be used")

    server.should_exit = True
    await asyncio.sleep(0.3)
    print("smoke_providers: OK")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        import traceback

        traceback.print_exc()
        raise SystemExit(f"smoke_providers: FAILED ({exc})") from exc
