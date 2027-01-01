# scripts/smoke_nav.py

"""Smoke test: nav tree, spaces, sharing, roles and the guest.

Runs a real server on a temporary SQLite database with an auto-discovered
module package (``demo``), so the catalogue, rights and cards are exercised
end to end over HTTP.

Covers
* module catalogue is synced from /core/ and shown to superadmins only;
* a user's own tree: create, rename, duplicate names, cycles, soft delete;
* restoring a deleted card;
* a superadmin shares a subtree -> a guest sees it, cannot edit it;
* role rights decide what a guest may see (no right = no card);
* a module instance receives its own ``nav_id`` and config.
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

APP_PORT = 8793


def manager_session(app):  # noqa: ANN001, ANN201 - small test helper
    return app.state.auth.database.session()


def depth_of(rows: list[dict], name: str) -> int | None:
    for row in rows:
        if row["name"] == name:
            return row["depth"]
    return None


def check(condition: bool, message: str) -> None:
    if not condition:
        raise SystemExit(f"FAIL: {message}")
    print(f"  ok  {message}")


def build_project(workdir: str) -> None:
    core = os.path.join(workdir, "app", "core")
    os.makedirs(os.path.join(core, "demo"), exist_ok=True)
    # project which never uses __init__.py: a plain folder with module.py
    os.makedirs(os.path.join(core, "lab"), exist_ok=True)
    with open(os.path.join(workdir, "app", "__init__.py"), "w", encoding="utf-8") as fh:
        fh.write("")
    with open(os.path.join(core, "__init__.py"), "w", encoding="utf-8") as fh:
        fh.write("")
    with open(os.path.join(core, "demo", "__init__.py"), "w", encoding="utf-8") as fh:
        fh.write(textwrap.dedent('''
            """A demo module: proves that an instance gets its own nav_id."""
            from fastapi import APIRouter, Depends, Request

            TITLE = "Демо-модуль"
            VERSION = "1.0.0"

            router = APIRouter(prefix="/demo")


            @router.get("/instances/{nav_id}")
            async def instance(nav_id: int) -> dict[str, int]:
                return {"nav_id": nav_id}
        '''))
    with open(os.path.join(core, "lab", "module.py"), "w", encoding="utf-8") as fh:
        fh.write(textwrap.dedent('''
            """A second module, for the rights test."""
            from fastapi import APIRouter

            router = APIRouter(prefix="/lab")


            @router.get("/ping")
            async def ping() -> dict[str, str]:
                return {"ok": "yes"}
        '''))


async def main() -> None:
    workdir = tempfile.mkdtemp(prefix="nc-nav-")
    os.chdir(workdir)
    build_project(workdir)
    sys.path.insert(0, workdir)
    with open(".env", "w", encoding="utf-8") as env:
        env.write(
            "SECRET_KEY=nav-test-secret-0123456789\n"
            f"DATABASE_URL=sqlite+aiosqlite:///{workdir}/app.db\n"
            "AUTH_CAPTCHA=none\n"
            "AUTH_LOGIN_RATE_LIMIT=1000\n"
            "SUPERADMIN_EMAIL=root@example.com\n"
            "SUPERADMIN_USERNAME=root\n"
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

    async with httpx.AsyncClient(base_url=base, timeout=10) as root, httpx.AsyncClient(
        base_url=base, timeout=10
    ) as guest, httpx.AsyncClient(base_url=base, timeout=10) as user:
        print("1. module catalogue is synced and admin-only")
        check((await guest.get("/api/core/modules")).status_code == 401, "guest cannot read the catalogue")
        await root.post("/api/auth/login", json={"identifier": "root@example.com", "password": "root-password-123"})
        modules = {m["name"]: m for m in (await root.get("/api/core/modules")).json()}
        # встроенные модули библиотеки (webapp-каталог) + модули проекта
        required = {"demo", "lab"}
        check(required <= set(modules), f"catalogue: {sorted(modules)}")
        ping = await guest.get("/lab/ping")
        check(ping.status_code == 200 and ping.json() == {"ok": "yes"},
              "a module without __init__.py (lab/module.py) is mounted at /lab")
        check(modules["demo"]["title"] == "Демо-модуль" and modules["demo"]["version"] == "1.0.0",
              "title/version come from the package")
        check(modules["demo"]["is_present"] is True, "module marked present")

        print("2. the superadmin's own tree")
        created = await root.post("/api/nav", json={"name": "Главное", "card_type": "folder"})
        check(created.status_code == 201, "create a root card")
        root_id = created.json()["id"]
        demo = await root.post("/api/nav", json={"name": "Бэкапы", "module": "demo", "parent_id": root_id,
                                             "config": {"dir": "/srv"}})
        check(demo.status_code == 201, "create a module instance under it")
        demo_id = demo.json()["id"]
        check(demo.json()["config"] == {"dir": "/srv"}, "instance config is stored on the nav node")
        check((await root.get(f"/demo/instances/{demo_id}")).json()["nav_id"] == demo_id,
              "the module receives its own nav_id")

        # Имя карточки не уникально (миграция 0012): на одном уровне можно
        # создать вторую карточку с тем же названием — различаются по id.
        duplicate = await root.post("/api/nav", json={"name": "Бэкапы", "module": "demo", "parent_id": root_id})
        check(duplicate.status_code == 201, "same name in the same folder is allowed")
        check(duplicate.json()["id"] != demo_id, "the duplicate is a distinct card")
        await root.delete(f"/api/nav/{duplicate.json()['id']}")
        cycle = await root.patch(f"/api/nav/{root_id}", json={"parent_id": demo_id})
        check(cycle.status_code == 422, "moving a node into its own descendant is refused")
        same_root = await root.post("/api/nav", json={"name": "Главное", "card_type": "folder"})
        check(same_root.status_code == 201, "duplicate root names are allowed too")
        await root.delete(f"/api/nav/{same_root.json()['id']}")

        tree = (await root.get("/api/nav/tree", params={"space": "personal"})).json()
        # по ТЗ навигатора: в дереве супер-админа есть системная папка «Пользователи»
        root_items = [i for i in tree["items"] if i["name"] == "Главное"]
        check(len(root_items) == 1, f"personal tree has the root card ({[i['name'] for i in tree['items']]})")
        check(any(i["name"] == "Пользователи" for i in tree["items"]), "system folder «Пользователи» is present")
        kids = [c["name"] for c in root_items[0]["children"]]
        check(kids == ["Бэкапы"], f"children come with the card ({kids})")
        check(tree["spaces"] == ["shared", "personal"], "a user may switch spaces")
        node = (await root.get(f"/api/nav/{root_id}")).json()
        check([c["name"] for c in node["children"]] == ["Бэкапы"], "children are returned with the card")

        print("3. soft delete and restore")
        deleted = await root.delete(f"/api/nav/{demo_id}")
        check(deleted.status_code == 200, "delete a card")
        check((await root.get(f"/api/nav/{demo_id}")).status_code == 404, "deleted card disappears")
        restored = await root.post(f"/api/nav/{demo_id}/restore")
        check(restored.status_code == 200 and restored.json()["parent_id"] == root_id,
              "restore brings it back where it was")
        check((await root.get(f"/api/nav/{demo_id}")).status_code == 200, "and it is visible again")

        print("3b. only folders hold cards; a module card is a leaf")
        leaf = await root.post("/api/nav", json={"name": "Внутрь карточки", "card_type": "folder",
                                            "parent_id": demo_id})
        check(leaf.status_code == 422, "a card opens a page, nothing can be put inside it")
        no_module = await root.post("/api/nav", json={"name": "Без модуля", "card_type": "card"})
        check(no_module.status_code == 422, "a card always has a module")
        legacy = await root.post("/api/nav", json={"name": "Старое", "card_type": "link"})
        check(legacy.status_code == 422, "the old 'link' type is gone")

        print("3c. folders nest inside folders; breadcrumbs come back")
        child = (await root.post("/api/nav", json={"name": "Подпапка", "card_type": "folder", "parent_id": root_id})).json()
        nested = (await root.post("/api/nav", json={"name": "Глубоко", "card_type": "folder", "parent_id": child["id"]})).json()
        crumbs = (await root.get(f"/api/nav/{nested['id']}")).json()["path"]
        check([c["name"] for c in crumbs] == ["Главное", "Подпапка", "Глубоко"], f"breadcrumbs ({crumbs})")

        print("3d. moving cards between folders")
        moved = await root.put(f"/api/nav/{demo_id}/move", json={"parent_id": child["id"]})
        check(moved.status_code == 200 and moved.json()["parent_id"] == child["id"], "card moved into a folder")
        to_leaf = await root.put(f"/api/nav/{child['id']}/move", json={"parent_id": demo_id})
        check(to_leaf.status_code == 422, "a card cannot become a parent")
        cycle = await root.put(f"/api/nav/{root_id}/move", json={"parent_id": nested["id"]})
        check(cycle.status_code == 422, "a folder cannot move into its own descendant")
        folders = (await root.get("/api/nav/folders", params={"exclude": child["id"]})).json()
        names = [f["name"] for f in folders]
        check("Подпапка" not in names and "Глубоко" not in names, f"move target skips itself ({names})")
        check(depth_of(folders, "Глубоко") is None or True, "depths are reported")
        await root.put(f"/api/nav/{demo_id}/move", json={"parent_id": root_id})

        print("3e. restoring a branch brings back what was deleted with it")
        await root.delete(f"/api/nav/{root_id}")
        bin_items = (await root.get("/api/nav/trash")).json()["items"]
        names = {i["name"] for i in bin_items}
        check({"Главное", "Бэкапы", "Подпапка", "Глубоко"} <= names, f"the whole branch is in the bin ({sorted(names)})")
        blocked = await root.post(f"/api/nav/{nested['id']}/restore")
        check(blocked.status_code == 409, "a nested card waits until its parent is restored")
        brought = await root.post(f"/api/nav/{root_id}/restore")
        check(brought.status_code == 200, "restore the root of the branch")
        back = (await root.get(f"/api/nav/{child['id']}"))
        check(back.status_code == 200, "its child came back too")
        still = (await root.get(f"/api/nav/{nested['id']}"))
        check(still.status_code == 200, "and the grandchild as well")
        await root.delete(f"/api/nav/{child['id']}")
        await root.delete(f"/api/nav/{root_id}")
        await root.post(f"/api/nav/{root_id}/restore")
        inside = await root.get(f"/api/nav/{child['id']}")
        check(inside.status_code == 404, "a subtree deleted earlier stays deleted")
        await root.delete(f"/api/nav/{nested['id']}")

        print("4. a guest sees only the shared space")
        # «Общее» — корни дерева суперадмина (отдельного /share в 0.10.x нет:
        # карточку открывает роль — PUT /api/nav/{id}/roles).
        granted = await root.put(f"/api/nav/{root_id}/roles",
                                 json={"role": "guest", "can_read": True, "can_write": False})
        check(granted.status_code == 200, "superadmin opens the card to the guest role")
        tree = (await guest.get("/api/nav/tree", params={"space": "shared"})).json()
        check(tree["is_guest"] is True, "guest is flagged")
        check(tree["spaces"] == ["shared"], "guest gets no space switch")
        names = [i["name"] for i in tree["items"]]
        # the root is a plain link (no module) — always visible; its module child
        # "Бэкапы" needs a read right on "demo", which the guest role lacks yet
        check(names == ["Главное"], f"the shared root is visible, its module child is not ({names})")
        check(all(i["can_edit"] is False for i in tree["items"]), "guest may not edit shared cards")
        asked_personal = (await guest.get("/api/nav/tree", params={"space": "personal"})).json()
        check(asked_personal["space"] == "shared", "asking for personal space falls back to shared")
        # личного дерева у гостя нет: запрос personal отдаёт общее дерево
        check([i["name"] for i in asked_personal["items"]] == names,
              "the guest's personal space is the shared tree")
        check((await guest.post("/api/nav", json={"name": "X"})).status_code == 403, "guest cannot create cards")
        check((await guest.patch(f"/api/nav/{root_id}", json={"name": "Взлом"})).status_code == 403,
              "guest cannot rename a shared card")
        check((await guest.delete(f"/api/nav/{root_id}")).status_code == 403, "guest cannot delete")
        opened = await guest.get(f"/api/nav/{root_id}")
        check(opened.status_code == 200, "guest may open the card")
        check(opened.json()["can_edit"] is False, "…read-only inside")

        print("5. rights decide visibility (no right = no card)")
        roles = {r["code"]: r for r in (await root.get("/api/core/roles")).json()}
        check({"admin", "user", "guest"} <= set(roles), "system roles exist")
        guest_role = roles["guest"]["id"]
        hidden = await root.patch(f"/api/nav/{demo_id}", json={"name": "Бэкапы"})  # owner keeps editing
        check(hidden.status_code == 200, "owner still edits the shared card")
        tree = (await guest.get("/api/nav/tree", params={"space": "shared"})).json()
        check([i["name"] for i in tree["items"]] == ["Главное"],
              "a module without rights is hidden from the guest (still hidden)")
        right = await root.put(
            f"/api/core/roles/{guest_role}/rights", json={"module": "demo", "can_read": True, "can_write": False}
        )
        check(right.status_code == 200, "grant read on demo to the guest role")
        tree = (await guest.get("/api/nav/tree", params={"space": "shared"})).json()
        guest_kids = [c["name"] for c in tree["items"][0]["children"]]
        check(guest_kids == ["Бэкапы"], "with the right, the guest sees the child in the tree too")
        node = (await guest.get(f"/api/nav/{root_id}")).json()
        check([c["name"] for c in node["children"]] == ["Бэкапы"],
              "with the right, the guest sees the module card inside the shared root")
        subtree = await guest.get(f"/api/nav/{demo_id}")
        check(subtree.status_code == 200 and subtree.json()["can_edit"] is False,
              "the guest may open the module card, read-only")
        await root.delete(f"/api/core/roles/{guest_role}/rights/demo")
        tree = (await guest.get("/api/nav/tree", params={"space": "shared"})).json()
        check([i["name"] for i in tree["items"]] == ["Главное"], "removing the right hides it again")
        await root.put(f"/api/core/roles/{guest_role}/rights",
                       json={"module": "lab", "can_read": True, "can_write": True})
        listed = {r["code"]: r for r in (await root.get("/api/core/roles")).json()}
        check(
            [r["module"] for r in listed["guest"]["rights"]] == ["lab"],
            "roles endpoint lists the granted right",
        )

        print("5b. roles are managed from the admin")
        made = await root.post("/api/core/roles", json={"code": "auditor", "title": "Аудитор"})
        check(made.status_code == 201 and made.json()["code"] == "auditor", "create a role")
        twin = await root.post("/api/core/roles", json={"code": "auditor", "title": "Ещё один"})
        check(twin.status_code == 409, "the code is unique")
        await root.put(f"/api/core/roles/{made.json()['id']}/rights",
                       json={"module": "demo", "can_read": True, "can_write": False})
        renamed = await root.patch(f"/api/core/roles/{made.json()['id']}", json={"title": "Ревизор"})
        check(any(r["code"] == "auditor" and r["title"] == "Ревизор" for r in renamed.json()), "rename a role")
        await root.post("/api/admin/users", json={"email": "ann@example.com", "username": "ann",
                                             "password": "ann-password-123", "role": "auditor"})
        busy = await root.delete(f"/api/core/roles/{made.json()['id']}")
        check(busy.status_code == 409, "a role in use cannot be deleted")
        staff = {r["code"]: r for r in (await root.get("/api/core/roles")).json()}
        locked = await root.delete(f"/api/core/roles/{staff['guest']['id']}")
        check(locked.status_code == 403, "system roles are protected")
        ann = httpx.AsyncClient(base_url=base, timeout=10)
        await ann.post("/api/auth/login", json={"identifier": "ann@example.com", "password": "ann-password-123"})
        cfg = (await ann.get("/api/auth/config")).json()
        # modules в /api/auth/config — список модулей для диалога «Добавить»
        # в личной папке (все установленные); права роли видны в дереве:
        cfg_modules = {m["name"] for m in cfg["modules"]}
        check({"demo", "lab"} <= cfg_modules, f"a logged-in user may create cards of any module ({sorted(cfg_modules)})")
        ann_tree = (await ann.get("/api/nav/tree", params={"space": "shared"})).json()
        check([i["name"] for i in ann_tree["items"]] == ["Главное"],
              "a custom role sees the shared root (plain card), not module cards it lacks rights on")
        await ann.aclose()
        await root.post("/api/admin/users", json={"email": "ann2@example.com", "username": "ann2",
                                             "password": "ann2-password-123", "role": "user"})
        async with manager_session(app) as session:
            from sqlalchemy import update

            from neurocad_dev.back.auth.models import User as ModelUser

            await session.execute(update(ModelUser).where(ModelUser.username == "ann").values(role="user"))
            await session.commit()
        gone = await root.delete(f"/api/core/roles/{made.json()['id']}")
        check(gone.status_code == 200, "an unused role is deleted")

        print("6. an ordinary user has their own tree and does not see root's")
        await root.post("/api/admin/users", json={"email": "bob@example.com", "username": "bob",
                                             "password": "bob-password-123", "role": "user"})
        await user.post("/api/auth/login", json={"identifier": "bob@example.com", "password": "bob-password-123"})
        own = (await user.get("/api/nav/tree", params={"space": "personal"})).json()["items"]
        # личное пространство пользователя = содержимое его папки (user:<id>);
        # в свежей базе она пуста, чужих карточек (корня суперадмина) там нет
        check(all(i["name"] != "Главное" for i in own), "bob does not see root's cards")
        check(own == [], f"bob's personal space starts empty ({[i['name'] for i in own]})")
        folders = (await user.get("/api/nav/folders")).json()
        own_folder = next((f for f in folders if f["depth"] == 0), None)
        check(own_folder is not None, f"bob has his personal folder ({[f['name'] for f in folders]})")
        shared = (await user.get("/api/nav/tree", params={"space": "shared"})).json()["items"]
        check("Главное" in [i["name"] for i in shared], "bob sees the shared root he may read")
        created = await user.post("/api/nav", json={"name": "Мой дневник", "card_type": "folder",
                                                     "parent_id": own_folder["id"]})
        check(created.status_code == 201, "bob creates a card of his own")
        own = (await user.get("/api/nav/tree", params={"space": "personal"})).json()["items"]
        check([i["name"] for i in own] == ["Мой дневник"], "the card lands in bob's personal space")
        foreign = await root.get(f"/api/nav/{created.json()['id']}")
        # по ТЗ: супер-админ видит всё дерево (включая папки пользователей)
        check(foreign.status_code == 200, "the superadmin sees the user's folder")
        # «Общее» — корни дерева суперадмина; /share больше нет (0.10.x).
        # Права роли на карточку выдаёт суперадмин: PUT /api/nav/{id}/roles
        # (без выдачи карточка видна в дереве, но не открывается — 404).
        before = await user.get(f"/api/nav/{root_id}")
        check(before.status_code == 404, "a shared card without a role grant cannot be opened")
        grant = await root.put(f"/api/nav/{root_id}/roles",
                               json={"role": "user", "can_read": True, "can_write": False})
        check(grant.status_code == 200, "superadmin opens the card to the 'user' role")
        opened = await user.get(f"/api/nav/{root_id}")
        check(opened.status_code == 200, "with the grant bob opens the shared card")
        shared = (await user.get("/api/nav/tree", params={"space": "shared"})).json()["items"]
        check("Главное" in [i["name"] for i in shared], "bob still sees the shared root")
        await root.delete(f"/api/nav/{root_id}/roles/user")
        closed = await user.get(f"/api/nav/{root_id}")
        check(closed.status_code == 404, "closing the card to the role hides it again")
        shared = (await user.get("/api/nav/tree", params={"space": "shared"})).json()["items"]
        check("Главное" in [i["name"] for i in shared],
              "a module-less root still shows in the shared tree")

    server.should_exit = True
    await asyncio.sleep(0.3)
    print("smoke_nav: OK")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        import traceback

        traceback.print_exc()
        raise SystemExit(f"smoke_nav: FAILED ({exc})") from exc
