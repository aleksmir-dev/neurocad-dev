# scripts/smoke_http.py

"""HTTP smoke test примера: examples/main.py через httpx / TestClient."""

import os
import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("SECRET_KEY", "smoke-secret-key-0123456789-0123456789ab")

from examples.main import app  # noqa: E402

client = TestClient(app)

r = client.get("/health")
assert r.status_code == 200 and r.json() == {"ok": True}, r.text

r = client.get("/users/1")
assert r.status_code == 200 and r.json() == {"name": "Alice"}, r.text

# AppError -> JSON 404 through register_exception_handlers
r = client.get("/users/99")
assert r.status_code == 404 and r.json()["detail"] == "user 99 not found", r.text

# BearerAuth.require -> 401 without a token
r = client.get("/users/1/private")
assert r.status_code == 401, r.text

token = client.get("/token").json()["access_token"]
r = client.get("/users/1/private", headers={"Authorization": f"Bearer {token}"})
assert r.status_code == 200 and r.json() == {"viewer": "demo", "name": "Alice"}, r.text

# BearerAuth.require rejects garbage tokens
r = client.get("/users/1/private", headers={"Authorization": "Bearer nope"})
assert r.status_code == 401, r.text

r = client.get("/openapi.json")
assert r.status_code == 200 and "/users/{user_id}" in r.json()["paths"], r.text

print("smoke_http: OK")
