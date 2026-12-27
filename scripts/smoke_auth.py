# scripts/smoke_auth.py

"""End-to-end check of the built-in auth/admin/UI layer (no pytest needed).

    python scripts/smoke_auth.py

Covers: config, math captcha (single use), superadmin bootstrap, login/cookie,
``/auth/me``, profile edit, admin stats/list/create/block/unblock/reset-password,
role enforcement, logout invalidation, public registration, weak-password
rejection, forgot-password, SPA serving and API 404s.
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

_TMP = tempfile.mkdtemp()
os.environ.update(
    SECRET_KEY="smoke-secret-key-0123456789-0123456789",
    DATABASE_URL=f"sqlite+aiosqlite:///{_TMP}/auth.db",
    SUPERADMIN_EMAIL="admin@example.com",
    SUPERADMIN_USERNAME="admin",
    SUPERADMIN_PASSWORD="admin-password-123",
    AUTH_EMAIL_VERIFICATION="false",
    AUTH_CAPTCHA="math",
)

from fastapi.testclient import TestClient  # noqa: E402

from neurocad_dev.back import create_app  # noqa: E402


def _answer(question: str) -> str:
    expr = question.replace(" = ?", "").replace("×", "*").replace("−", "-")
    return str(eval(expr))  # noqa: S307 - the test solves the shown example


def _captcha(client: TestClient) -> dict[str, str]:
    cap = client.get("/api/auth/captcha").json()
    return {"captcha_id": cap["id"], "captcha_answer": _answer(cap["question"])}


def run() -> None:
    app = create_app()
    with TestClient(app) as client:
        cfg = client.get("/api/auth/config").json()
        assert cfg["captcha"] == "math" and cfg["registration_enabled"] is True, cfg
        assert client.get("/api/auth/captcha").json()["question"], "math captcha question"

        # superadmin bootstrapped and logs in
        r = client.post(
            "/api/auth/login",
            json={"identifier": "admin@example.com", "password": "admin-password-123", **_captcha(client)},
        )
        assert r.status_code == 200, r.text
        admin = r.json()
        assert admin["role"] == "admin"
        assert client.get("/api/auth/me").json()["email"] == "admin@example.com"

        # profile
        r = client.patch("/api/profile", json={"display_name": "Super Admin", "bio": "hello"})
        assert r.status_code == 200 and r.json()["profile"]["display_name"] == "Super Admin", r.text

        # admin
        # preset-пользователи: admin + guest (роль guest, заглушка) — всегда 2
        users = client.get("/api/admin/users").json()
        emails = {u["email"] for u in users.get("items", [])}
        assert "admin@example.com" in emails and "guest@neurocad.local" in emails, emails
        assert client.get("/api/admin/stats").json()["users"] == len(users.get("items", []))
        assert users["total"] == client.get("/api/admin/stats").json()["users"]
        r = client.post(
            "/api/admin/users",
            json={"email": "u1@example.com", "username": "user1", "password": "user-pass-1", "role": "user"},
        )
        assert r.status_code == 201, r.text
        uid = r.json()["id"]
        assert client.patch(f"/api/admin/users/{uid}", json={"is_active": False}).json()["is_active"] is False
        assert client.patch(f"/api/admin/users/{uid}", json={"is_active": True}).json()["is_active"] is True
        assert client.patch(f"/api/admin/users/{admin['id']}", json={"is_active": False}).status_code == 403

        temp = client.post(f"/api/admin/users/{uid}/reset-password").json()["temporary_password"]
        assert len(temp) > 5

        # regular user: can log in with the temporary password, cannot reach /admin
        client.post("/api/auth/logout")
        assert (
            client.post("/api/auth/login", json={"identifier": "user1", "password": temp, **_captcha(client)}).status_code
            == 200
        )
        assert client.get("/api/admin/users").status_code == 403

        # logout invalidates the session server-side
        client.post("/api/auth/logout")
        assert client.get("/api/auth/me").status_code == 401

        # public registration with captcha; captcha is single use
        cap = _captcha(client)
        r = client.post(
            "/api/auth/register",
            json={
                "email": "new@example.com",
                "username": "newbie",
                "password": "newbie-password",
                **cap,
            },
        )
        assert r.status_code == 200, r.text
        r = client.post(
            "/api/auth/register",
            json={"email": "new2@example.com", "username": "newbie2", "password": "newbie-password", **cap},
        )
        assert r.status_code == 400, r.text

        # weak password
        cap = _captcha(client)
        r = client.post(
            "/api/auth/register",
            json={"email": "weak@example.com", "username": "weakuser", "password": "short", **cap},
        )
        assert r.status_code == 422, r.text

        # forgot password (SMTP is not configured: still 200, nothing is revealed)
        assert client.post("/api/auth/password/forgot", json={"email": "user1@example.com", **_captcha(client)}).status_code == 200

        # SPA + API routing. Сборка оболочки (dist/index.html) есть не всегда
        # (в CI до шага сборки фронта) — SPA-маршруты проверяем, только если она есть.
        from neurocad_dev.front.server import active_dist

        has_spa = (active_dist() / "index.html").is_file()
        assert client.get("/").status_code == 200
        browser = {"accept": "text/html"}
        if has_spa:
            assert client.get("/dashboard", headers=browser).status_code == 200
        assert client.get("/api/admin/users").status_code == 401  # API, not the SPA
        assert client.get("/api/auth/unknown").status_code == 404
        assert client.get("/docs").status_code == 200


if __name__ == "__main__":
    run()
    print("smoke_auth: OK")
