# scripts/smoke_social.py

"""Smoke test: /api/auth/config, admin settings API and DB-backed overrides.

Соцвходы (Яндекс, VK ID, Сбер ID, Mail.ru, MAX) вынесены из библиотеки во
внешний модуль «Вход через партнёров» (`app/core/partner_login`, коммит
a98b31d): библиотека отдаёт их в `/api/auth/config` через реестр методов
входа (`providers`, kind=oauth|miniapp). Этот тест проверяет то, что осталось
в библиотеке:

* `/api/auth/config` отдаёт `providers` (реестр), а не `social`;
* `captcha` и прочие значения берутся из БД (nc_settings), а не из .env;
* админ-API настроек: плоские ключи, секреты только ``has_value``;
* значения БД переопределяют .env, сброс возвращает дефолт;
* настройки — только админу.
"""

from __future__ import annotations

import asyncio
import os
import sys
import tempfile
import threading

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

import httpx  # noqa: E402
import uvicorn  # noqa: E402

from neurocad_dev.back import create_app  # noqa: E402
from neurocad_dev.back.settings_store import SettingsStore  # noqa: E402

APP_PORT = 8791


def start(server: uvicorn.Server) -> threading.Thread:
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    return thread


async def wait_ready(url: str) -> None:
    async with httpx.AsyncClient(timeout=1) as client:
        for _ in range(100):
            try:
                await client.get(url)
                return
            except httpx.HTTPError:
                await asyncio.sleep(0.1)
    raise SystemExit(f"server on {url} did not start")


def check(condition: bool, message: str) -> None:
    if not condition:
        raise SystemExit(f"FAIL: {message}")
    print(f"  ok  {message}")


async def main() -> None:
    workdir = tempfile.mkdtemp(prefix="nc-settings-")
    os.chdir(workdir)
    with open(".env", "w", encoding="utf-8") as env:
        env.write(
            "SECRET_KEY=social-test-secret-0123456789\n"
            f"DATABASE_URL=sqlite+aiosqlite:///{workdir}/app.db\n"
            "BASE_URL=http://127.0.0.1:8791\n"
            "AUTH_CAPTCHA=math\n"
            "SUPERADMIN_EMAIL=admin@example.com\n"
            "SUPERADMIN_PASSWORD=admin-password-123\n"
        )

    app = create_app()
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=APP_PORT, log_level="warning"))
    start(server)
    base = f"http://127.0.0.1:{APP_PORT}"
    await wait_ready(base + "/api/auth/config")

    manager = app.state.auth
    async with manager.database.session() as session:
        store = SettingsStore(session, manager.settings)
        await store.set_many({"auth.captcha.kind": "none", "auth.login_rate_limit": 1000})

    async with httpx.AsyncClient(base_url=base, follow_redirects=False, timeout=10) as client:
        print("1. /api/auth/config: providers registry, not the removed social list")
        config = (await client.get("/api/auth/config")).json()
        check("providers" in config and "social" not in config,
              "/api/auth/config exposes providers (not social)")
        # реестр методов входа по умолчанию пуст: логин/пароль обрабатывается
        # напрямую (не через провайдера); провайдеров регистрируют модули проекта
        # (напр. partner_login — Яндекс, VK ID, Сбер ID, Mail.ru, MAX)
        check(isinstance(config["providers"], list), "providers is a list (empty without modules)")
        check(all(p["kind"] in ("password", "oauth", "miniapp") for p in config["providers"]),
              "every provider declares a known kind")
        check(config["captcha"] == "none", "captcha=none comes from the database, not .env")

    async with httpx.AsyncClient(base_url=base, follow_redirects=False, timeout=10) as admin:
        await admin.post(
            "/api/auth/login", json={"identifier": "admin@example.com", "password": "admin-password-123"}
        )
        print("2. admin settings API")
        payload = (await admin.get("/api/admin/settings")).json()
        check("setting_values" in payload and "setting_definitions" in payload, "flat key names (UI mapper safe)")
        check(payload["setting_values"]["auth.captcha.kind"]["value"] == "none",
              "DB value is reported for captcha")
        secrets = [d for d in payload["setting_definitions"] if d["secret"]]
        check(all(d["default"] is None for d in secrets), "secret defaults never leave the server")
        check(
            all(v["value"] is None for k, v in payload["setting_values"].items()
                if any(d["secret"] and d["key"] == k for d in payload["setting_definitions"])),
            "secret values are not returned",
        )
        saved = (await admin.patch(
            "/api/admin/settings", json={"values": {"auth.password_min_length": 10}}
        )).json()
        check(saved["setting_values"]["auth.password_min_length"]["value"] == 10, "int setting saved")
        bad = await admin.patch("/api/admin/settings", json={"values": {"auth.password_min_length": 2}})
        check(bad.status_code == 422, "absurd password length rejected")
        restored = (await admin.delete("/api/admin/settings/auth.password_min_length")).json()
        check(restored["setting_values"]["auth.password_min_length"]["is_default"] is True,
              "reset falls back to default")

        print("3. values stored in the database beat .env")
        await admin.patch("/api/admin/settings", json={"values": {"auth.access_token_minutes": 42}})
        changed = (await admin.get("/api/admin/settings")).json()
        check(
            changed["setting_values"]["auth.access_token_minutes"]["value"] == 42
            and any(d["key"] == "auth.access_token_minutes" and d["overridden"]
                    for d in changed["setting_definitions"]),
            "override is visible as `overridden`",
        )
        await admin.delete("/api/admin/settings/auth.access_token_minutes")
        restored = (await admin.get("/api/admin/settings")).json()
        minutes = restored["setting_values"]["auth.access_token_minutes"]
        check(minutes["value"] == 60 and minutes["is_default"] is True,
              "after reset the .env/default value is back (60)")

        print("4. settings are admin-only")
        outsider = httpx.AsyncClient(base_url=base, follow_redirects=False, timeout=10)
        forbidden = await outsider.get("/api/admin/settings")
        check(forbidden.status_code == 401, "settings are admin-only")
        write = await outsider.patch("/api/admin/settings", json={"values": {"auth.captcha.kind": "math"}})
        check(write.status_code == 401, "anonymous cannot write settings")
        await outsider.aclose()

    server.should_exit = True
    await asyncio.sleep(0.3)
    print("smoke_social: OK")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        import traceback

        traceback.print_exc()
        raise SystemExit(f"smoke_social: FAILED ({exc})") from exc
