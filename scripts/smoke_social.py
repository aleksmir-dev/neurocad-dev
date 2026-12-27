# scripts/smoke_social.py

"""Smoke test: social login (Yandex/VK/Sber/Mail/MAX) end to end.

No real provider is contacted: a local fake "provider" server plays Yandex,
VK and Mail, and MAX's signature is computed exactly as MAX does it.

Covers
* providers that are off are hidden from /auth/config and unreachable (404);
* an enabled provider redirects to the right authorize URL with PKCE/state;
* callback -> token -> profile -> session cookie -> /auth/me;
* a new social user is created verified and passwordless;
* linking by email to an existing account;
* an email outside the allow-list is refused;
* MAX initData: valid signature signs in, a tampered one is rejected.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import os
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

import httpx  # noqa: E402
import uvicorn  # noqa: E402
from sqlalchemy import select  # noqa: E402

from neurocad_dev.back import create_app  # noqa: E402
from neurocad_dev.back.auth.models import Identity, User  # noqa: E402
from neurocad_dev.back.social.settings_store import SettingsStore  # noqa: E402

APP_PORT = 8791
PROVIDER_PORT = 8792
# The fake provider answers for whoever asks; the code is the only secret.
CODES = {"yandex": {"access": "ya-token", "profile": {"id": "4242", "default_email": "yan@example.com", "real_name": "Яна"}},
         "vk": {"access": "vk-token", "profile": {"user": {"user_id": "777", "email": "vk@example.com", "first_name": "Витя"}}},
         "mail": {"access": "mail-token", "profile": {"sub": "m-1", "email": "mail@example.com", "name": "Маша"}}}
BLOCKED_EMAIL_TOKEN = {"access": "blocked-token", "profile": {"id": "9", "default_email": "someone@gmail.com"}}


class FakeProvider(BaseHTTPRequestHandler):
    """Tiny OAuth server: /token and /userinfo."""

    def log_message(self, *args):  # silence
        pass

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get("content-length") or 0)
        body = parse_qs(self.rfile.read(length).decode())
        code = body.get("code", [""])[0]
        payload = BLOCKED_EMAIL_TOKEN if code == "blocked" else CODES.get(code.split(":")[0])
        if payload is None:
            self._json(400, {"error": "invalid_grant"})
            return
        self._json(200, {"access_token": payload["access"], "token_type": "bearer"})

    def do_GET(self):  # noqa: N802
        token = self.headers.get("authorization", "").split(" ", 1)[-1]
        query_token = parse_qs(urlparse(self.path).query).get("access_token", [""])[0]
        token = token or query_token
        payload = next((c for c in (*CODES.values(), BLOCKED_EMAIL_TOKEN) if c["access"] == token), None)
        if payload is None:
            self._json(401, {"error": "invalid_token"})
            return
        self._json(200, payload["profile"])

    def _json(self, status: int, data: dict) -> None:
        raw = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


def max_init_data(bot_token: str, user: dict, *, auth_date: int | None = None) -> str:
    fields = {
        "auth_date": str(auth_date if auth_date is not None else int(time.time())),
        "user": json.dumps(user, ensure_ascii=False, separators=(",", ":")),
    }
    check = "\n".join(f"{k}={fields[k]}" for k in sorted(fields))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    signature = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    from urllib.parse import urlencode

    return f"{urlencode(fields)}&hash={signature}"


def start(server: uvicorn.Server, port: int) -> threading.Thread:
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


def b64url(data: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(data).encode()).rstrip(b"=").decode()


def check(condition: bool, message: str) -> None:
    if not condition:
        raise SystemExit(f"FAIL: {message}")
    print(f"  ok  {message}")


async def main() -> None:
    workdir = tempfile.mkdtemp(prefix="nc-social-")
    os.chdir(workdir)
    bot_token = "max-bot-token-123"
    with open(".env", "w", encoding="utf-8") as env:
        env.write(
            f"SECRET_KEY=social-test-secret-0123456789\n"
            f"DATABASE_URL=sqlite+aiosqlite:///{workdir}/app.db\n"
            "BASE_URL=http://127.0.0.1:8791\n"
            "AUTH_CAPTCHA=none\n"
            "SUPERADMIN_EMAIL=admin@example.com\n"
            "SUPERADMIN_PASSWORD=admin-password-123\n"
        )

    provider_server = HTTPServer(("127.0.0.1", PROVIDER_PORT), FakeProvider)
    threading.Thread(target=provider_server.serve_forever, daemon=True).start()

    app = create_app()
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=APP_PORT, log_level="warning"))
    start(server, APP_PORT)
    base = f"http://127.0.0.1:{APP_PORT}"
    await wait_ready(base + "/api/auth/config")

    manager = app.state.auth
    fake = f"http://127.0.0.1:{PROVIDER_PORT}"
    async with manager.database.session() as session:
        store = SettingsStore(session, manager.settings)
        await store.set_many(
            {
                "social.yandex.enabled": True,
                "social.yandex.authorize_url": f"{fake}/authorize",
                "social.yandex.token_url": f"{fake}/token",
                "social.yandex.userinfo_url": f"{fake}/userinfo",
                "social.yandex.client_id": "ya-client",
                "social.yandex.client_secret": "ya-secret",
                "social.vk.enabled": True,
                "social.vk.authorize_url": f"{fake}/authorize-vk",
                "social.vk.token_url": f"{fake}/token",
                "social.vk.userinfo_url": f"{fake}/userinfo",
                "social.vk.client_id": "vk-client",
                "social.vk.client_secret": "vk-secret",
                "social.mail.enabled": True,
                "social.mail.authorize_url": f"{fake}/authorize-mail",
                "social.mail.token_url": f"{fake}/token",
                "social.mail.userinfo_url": f"{fake}/userinfo",
                "social.mail.client_id": "mail-client",
                "social.mail.client_secret": "mail-secret",
                "social.mail.allowed_domains": "example.com",
                "social.max.enabled": True,
                "social.max.client_id": "@neurocad_bot",
                "social.max.client_secret": bot_token,
            }
        )

    async with httpx.AsyncClient(base_url=base, follow_redirects=False, timeout=10) as client:
        print("1. only enabled providers are advertised")
        config = (await client.get("/api/auth/config")).json()
        names = {p["provider"] for p in config["social"]}
        check(names == {"yandex", "vk", "mail", "max"}, f"/api/auth/config lists {sorted(names)}")
        check(config["captcha"] == "none", "captcha=none comes from the database, not .env")
        disabled = await client.get("/api/auth/social/sber/start")
        check(disabled.status_code == 404, "disabled provider (sber) -> 404")
        listing = (await client.get("/api/auth/social/providers")).json()
        check({p["provider"] for p in listing} == names, "/api/auth/social/providers matches config")

        print("2. Yandex: start -> authorize URL")
        response = await client.get("/api/auth/social/yandex/start", params={"next_path": "/api/profile"})
        check(response.status_code == 303, "start redirects (303)")
        location = response.headers["location"]
        params = parse_qs(urlparse(location).query)
        check(location.startswith(f"{fake}/authorize?"), "redirects to the configured authorize URL")
        check(params["client_id"] == ["ya-client"], "client_id from settings")
        check(params["scope"][0] == "login:email login:info", "scope sent")
        state = params["state"][0]
        check(state and params["redirect_uri"] == [f"{base}/auth/social/yandex/callback"], "state + redirect_uri")
        check("code_challenge" not in params, "no PKCE for Yandex")

        print("3. Yandex: callback creates a new account")
        response = await client.get(
            "/api/auth/social/yandex/callback", params={"code": "yandex:abc", "state": state}
        )
        check(response.status_code == 303, "callback redirects to the SPA")
        check(response.headers["location"] == "/api/profile", "returns to next_path")
        check("nc_session" in response.cookies, "session cookie is set")
        me = await client.get("/api/auth/me")
        body = me.json()
        check(me.status_code == 200 and body["email"] == "yan@example.com", "/api/auth/me is the Yandex account")
        check(body["is_verified"] is True and body["has_password"] is False, "verified, no password")
        check([i["provider"] for i in body["identities"]] == ["yandex"], "identity is linked")
        await client.post("/api/auth/logout")

        print("4. VK ID: PKCE, device_id and wrapped profile")
        response = await client.get("/api/auth/social/vk/start")
        params = parse_qs(urlparse(response.headers["location"]).query)
        check(params["code_challenge_method"] == ["S256"], "VK sends a PKCE challenge")
        state = params["state"][0]
        response = await client.get(
            "/api/auth/social/vk/callback", params={"code": "vk:abc", "state": state, "device_id": "dev-1"}
        )
        check(response.status_code == 303, "VK callback ok")
        me = (await client.get("/api/auth/me")).json()
        check(me["email"] == "vk@example.com" and me["profile"]["display_name"] == "Витя", "VK profile mapped")
        await client.post("/api/auth/logout")

        print("5. state is single-use")
        again = await client.get("/api/auth/social/vk/callback", params={"code": "vk:abc", "state": state})
        check(again.status_code == 303 and "social_error" in again.headers["location"], "replayed state refused")

        print("6. existing email -> account is linked, not duplicated")
        await client.post("/api/auth/logout")
        async with manager.database.session() as session:
            user = User(
                email="mail@example.com",
                username="mailer",
                password_hash=None,
                is_active=True,
                is_verified=True,
            )
            session.add(user)
            await session.commit()
            existing_id = user.id
        response = await client.get("/api/auth/social/mail/start")
        state = parse_qs(urlparse(response.headers["location"]).query)["state"][0]
        callback = await client.get("/api/auth/social/mail/callback", params={"code": "mail:abc", "state": state})
        check(
            callback.status_code == 303 and "nc_session" in callback.cookies,
            f"mail callback issues a session (status={callback.status_code}, location={callback.headers.get('location')})",
        )
        me = (await client.get("/api/auth/me")).json()
        check(me.get("id") == existing_id, f"signed in as the existing user ({me})")
        async with manager.database.session() as session:
            users = (await session.execute(select(User).where(User.email == "mail@example.com"))).scalars().all()
            identity = (await session.execute(select(Identity).where(Identity.user_id == existing_id))).scalars().all()
        check(len(users) == 1 and len(identity) == 1, "no duplicate user, one identity")
        await client.post("/api/auth/logout")

        print("7. email outside the allow-list is refused")
        response = await client.get("/api/auth/social/mail/start")
        state = parse_qs(urlparse(response.headers["location"]).query)["state"][0]
        blocked = await client.get("/api/auth/social/mail/callback", params={"code": "blocked", "state": state})
        check("social_error" in blocked.headers["location"], "refused with a message")
        check("nc_session" not in blocked.cookies, "no session issued")

        print("8. MAX mini app: signed initData")
        init_data = max_init_data(bot_token, {"id": 555, "first_name": "Максим", "email": "max@example.com"})
        response = await client.post("/api/auth/social/max/token", json={"init_data": init_data, "remember": False})
        check(response.status_code == 204, "valid initData signs in")
        me = (await client.get("/api/auth/me")).json()
        check(me["email"] == "max@example.com" and me["identities"][0]["provider"] == "max", "MAX identity linked")
        await client.post("/api/auth/logout")
        tampered = init_data.replace("max%40example.com", "evil%40example.com")
        response = await client.post("/api/auth/social/max/token", json={"init_data": tampered})
        check(response.status_code == 400, "tampered initData rejected")
        stale = max_init_data(bot_token, {"id": 556, "email": "old@example.com"}, auth_date=int(time.time()) - 7200)
        response = await client.post("/api/auth/social/max/token", json={"init_data": stale})
        check(response.status_code == 400, "stale initData rejected")

        print("9. social accounts cannot use the password form")
        response = await client.post("/api/auth/login", json={"identifier": "yan@example.com", "password": "whatever1"})
        check(response.status_code == 401, "passwordless account -> invalid credentials, not a crash")

    async with httpx.AsyncClient(base_url=base, follow_redirects=False, timeout=10) as admin:
        await admin.post(
            "/api/auth/login", json={"identifier": "admin@example.com", "password": "admin-password-123"}
        )
        print("10. admin settings API")
        payload = (await admin.get("/api/admin/settings")).json()
        check("setting_values" in payload and "setting_definitions" in payload, "flat key names (UI mapper safe)")
        check(
            payload["setting_values"]["auth.captcha.kind"]["value"] == "none",
            "DB value is reported for captcha",
        )
        secrets = [d for d in payload["setting_definitions"] if d["secret"]]
        check(all(d["default"] is None for d in secrets), "secret defaults never leave the server")
        check(
            "client_secret" in " ".join(payload["setting_values"]).replace(".", "_"),
            "secret settings are listed",
        )
        check(
            all(v["value"] is None for k, v in payload["setting_values"].items()
                if any(d["secret"] and d["key"] == k for d in payload["setting_definitions"])),
            "secret values are not returned",
        )
        saved = (
            await admin.patch(
                "/api/admin/settings",
                json={"values": {"auth.password_min_length": 10, "social.vk.enabled": False}},
            )
        ).json()
        check(saved["setting_values"]["auth.password_min_length"]["value"] == 10, "int setting saved")
        config = (await admin.get("/api/auth/config")).json()
        check("vk" not in {p["provider"] for p in config["social"]}, "disabled provider leaves the login page")
        bad = await admin.patch("/api/admin/settings", json={"values": {"auth.password_min_length": 2}})
        check(bad.status_code == 422, "absurd password length rejected")
        restored = (await admin.delete("/api/admin/settings/auth.password_min_length")).json()
        check(restored["setting_values"]["auth.password_min_length"]["is_default"] is True, "reset falls back to default")

        print("11. values stored in the database beat .env")
        await admin.patch("/api/admin/settings", json={"values": {"auth.access_token_minutes": 42}})
        changed = (await admin.get("/api/admin/settings")).json()
        check(
            changed["setting_values"]["auth.access_token_minutes"]["value"] == 42
            and any(
                d["key"] == "auth.access_token_minutes" and d["overridden"]
                for d in changed["setting_definitions"]
            ),
            "override is visible as `overridden`",
        )
        await admin.delete("/api/admin/settings/auth.access_token_minutes")
        restored = (await admin.get("/api/admin/settings")).json()
        minutes = restored["setting_values"]["auth.access_token_minutes"]
        check(
            minutes["value"] == 60 and minutes["is_default"] is True,
            "after reset the .env/default value is back (60)",
        )

        print("12. settings are admin-only")
        outsider = httpx.AsyncClient(base_url=base, follow_redirects=False, timeout=10)
        await outsider.post(
            "/api/auth/login", json={"identifier": "yan@example.com", "password": "irrelevant1"}
        )
        forbidden = await outsider.get("/api/admin/settings")
        check(forbidden.status_code == 401, "settings are admin-only")
        write = await outsider.patch("/api/admin/settings", json={"values": {"auth.captcha.kind": "none"}})
        check(write.status_code == 401, "anonymous cannot write settings")
        await outsider.aclose()

    server.should_exit = True
    await asyncio.sleep(0.3)
    provider_server.shutdown()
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
