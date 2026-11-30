"""HTTP smoke test примера: examples/main.py через httpx."""

import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from examples.main import app  # noqa: E402

client = TestClient(app)

r = client.get("/health")
assert r.status_code == 200 and r.json() == {"ok": True}, r.text

r = client.get("/users/hello/Alice")
assert r.status_code == 200 and r.json() == {"hello": "Alice"}, r.text

r = client.get("/openapi.json")
assert r.status_code == 200 and "/users/hello/{name}" in r.json()["paths"], r.text

print("smoke_http: OK")
