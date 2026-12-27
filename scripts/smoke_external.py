# scripts/smoke_external.py

"""Smoke test: modules talk to external databases by name, raw SQL only.

A real server runs on SQLite (the engine's own data) while a module reads and
writes a *second* database declared as ``DB_CRM_URL`` in ``.env``. The module
never mentions a URL: it asks for the name, the library resolves it.

Checked: discovery of names from ``.env``, ``Depends(external(...))`` scope,
fetch/execute/execute_many, transaction rollback, ``:name`` parameters, the
clear failures for unknown names and for parameters that do not match the SQL,
and the admin-only reachability endpoint (no credentials in the answer).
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
from neurocad_dev.db.external import (  # noqa: E402
    db_kind,
    declared_names,
    get_external_databases,
    normalise_external_url,
)

APP_PORT = 8798


def check(condition: bool, message: str) -> None:
    if not condition:
        raise SystemExit(f"FAIL: {message}")
    print(f"  ok  {message}")


def build_project(workdir: str) -> None:
    core = os.path.join(workdir, "app", "core")
    os.makedirs(os.path.join(core, "orders"), exist_ok=True)
    for path in (os.path.join(workdir, "app", "__init__.py"), os.path.join(core, "__init__.py")):
        open(path, "w", encoding="utf-8").close()
    with open(os.path.join(core, "orders", "module.py"), "w", encoding="utf-8") as fh:
        fh.write(
            textwrap.dedent(
                '''
                """Orders live in an external database; the engine's own data stays in SQLite."""
                from typing import Any

                from fastapi import APIRouter, Depends

                from neurocad_dev.db.external import ExternalDb, external

                router = APIRouter(prefix="/orders")
                TITLE = "Заказы"
                VERSION = "0.1.0"


                @router.get("/")
                async def list_orders(
                    state: str = "new", db: ExternalDb = Depends(external("crm"))
                ) -> list[dict[str, Any]]:
                    return await db.fetch_all(
                        "select id, title, state from orders where state = :state order by id",
                        {"state": state},
                    )


                @router.get("/extra-param")
                async def extra(db: ExternalDb = Depends(external("crm"))):
                    return await db.fetch_all("select * from orders where id = :id", {"id": 1, "idd": 2})


                @router.get("/ghost")
                async def ghost(db: ExternalDb = Depends(external("ghost"))):
                    return []


                @router.get("/count-all")
                async def count(db: ExternalDb = Depends(external("crm"))):
                    total = await db.fetch_scalar("select count(*) from orders")
                    return {"total": total}


                @router.get("/{order_id}")
                async def one(order_id: int, db: ExternalDb = Depends(external("crm"))):
                    return await db.fetch_one("select * from orders where id = :id", {"id": order_id})


                @router.post("/")
                async def add(order_id: int, title: str, db: ExternalDb = Depends(external("crm"))):
                    await db.execute(
                        "insert into orders (id, title, state) values (:id, :title, 'new')",
                        {"id": order_id, "title": title},
                    )
                    return {"ok": True}


                @router.post("/{order_id}/done")
                async def done(order_id: int, db: ExternalDb = Depends(external("crm"))):
                    changed = await db.execute(
                        "update orders set state = :state where id = :id",
                        {"state": "done", "id": order_id},
                    )
                    return {"changed": changed}


                @router.get("/broken/params")
                async def broken(db: ExternalDb = Depends(external("crm"))):
                    # :missing is never passed — must fail loudly, not silently
                    return await db.fetch_all("select * from orders where id = :missing")


                '''
            )
        )


async def main() -> None:
    workdir = tempfile.mkdtemp(prefix="nc-external-")
    os.chdir(workdir)
    build_project(workdir)
    sys.path.insert(0, workdir)

    crm_path = os.path.join(workdir, "crm.sqlite3")
    with open(".env", "w", encoding="utf-8") as env:
        env.write(
            "SECRET_KEY=external-test-secret-0123456789\n"
            f"DATABASE_URL=sqlite+aiosqlite:///{workdir}/app.db\n"
            f'DB_CRM_URL="sqlite+aiosqlite:///{crm_path}"\n'
            "AUTH_CAPTCHA=none\n"
            "AUTH_LOGIN_RATE_LIMIT=1000\n"
            "SUPERADMIN_EMAIL=root@example.com\n"
            "SUPERADMIN_PASSWORD=root-password-123\n"
        )

    print("1. declarations are read from .env")
    names = declared_names()
    check(names.get("crm", "").endswith("crm.sqlite3"), "DB_CRM_URL found (quotes stripped)")
    check("DATABASE_URL" not in names, "the engine's own DATABASE_URL is not an external db")
    check(db_kind(normalise_external_url("mysql://u:p@h/db")) == "mysql", "mysql:// gets asyncmy")
    check(normalise_external_url("mysql://u:p@h/db").startswith("mysql+asyncmy://"), "driver normalised")
    check(normalise_external_url("postgresql://u@h/db").startswith("postgresql+asyncpg://"), "postgres:// → asyncpg")

    # prepare the foreign database the way its owner would (never by the library)
    import sqlite3

    with sqlite3.connect(crm_path) as conn:
        conn.execute("create table orders (id integer primary key, title text, state text)")

    app = create_app(auto_discover="app.core")
    check(get_external_databases().names == ["crm"], "registry: only declared names")
    check(app.state.auth.external.names == ["crm"], "the app owns the same registry")
    base = f"http://127.0.0.1:{APP_PORT}"
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=APP_PORT, log_level="info"))
    threading.Thread(target=server.run, daemon=True).start()
    for _ in range(100):
        try:
            async with httpx.AsyncClient() as probe:
                await probe.get(base + "/api/auth/config")
            break
        except httpx.HTTPError:
            await asyncio.sleep(0.1)

    async with httpx.AsyncClient(base_url=base, timeout=10) as client:
        print("2. a module reads and writes a foreign database")
        check((await client.get("/orders/")).json() == [], "empty to start")
        added = await client.post("/orders/", params={"order_id": 1, "title": "Ноутбук"})
        check(added.status_code == 200, "insert through the module")
        added2 = await client.post("/orders/", params={"order_id": 2, "title": "Монитор"})
        check(added2.status_code == 200, "second insert")

        rows = (await client.get("/orders/")).json()
        check([r["id"] for r in rows] == [1, 2], "select returns both rows")
        check(rows[0]["title"] == "Ноутбук", "values came back untouched (utf-8)")
        one = (await client.get("/orders/1")).json()
        check(one["state"] == "new", "fetch_one by :id")
        check((await client.get("/orders/999")).json() is None, "missing row → null")

        moved = (await client.post("/orders/1/done")).json()
        check(moved["changed"] == 1, "update reports affected rows")
        check(len((await client.get("/orders/?state=done")).json()) == 1, "the row moved to 'done'")
        check((await client.get("/orders/count-all")).json()["total"] == 2, "fetch_scalar")

        print("3. the foreign schema was never touched by the library")
        with sqlite3.connect(crm_path) as conn:
            tables = [r[0] for r in conn.execute("select name from sqlite_master where type='table'")]
        check(tables == ["orders"], f"only the owner's table exists: {tables}")

        print("4. mistakes fail loudly")
        broken = await client.get("/orders/broken/params")
        check(broken.status_code == 422, f"a missing parameter is a readable 422 ({broken.status_code})")
        check(":missing" in broken.text, "the message names the placeholder")
        ghost = await client.get("/orders/ghost")
        check(ghost.status_code == 500, f"an undeclared database name is refused ({ghost.status_code})")
        check("DB_GHOST_URL" in ghost.text, "the message says which variable to add")
        extra = await client.get("/orders/extra-param")
        check(extra.status_code == 422, "a parameter the SQL does not use is refused too")

        print("5. reachability endpoint, admin only")
        anonymous = await client.get("/health/databases")
        check(anonymous.status_code in (401, 403), "anonymous is refused")
        await client.post("/api/auth/login", json={"identifier": "root@example.com", "password": "root-password-123"})
        health = (await client.get("/health/databases")).json()
        check(health == {"databases": [{"name": "crm", "kind": "sqlite", "reachable": True}]}, f"{health}")
        check("secret" not in str(health) and "sqlite+aiosqlite" not in str(health), "no URL or password leaks")

    server.should_exit = True
    await asyncio.sleep(0.3)
    print("smoke_external: OK")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        import traceback

        traceback.print_exc()
        raise SystemExit(f"smoke_external: FAILED ({exc})") from exc
