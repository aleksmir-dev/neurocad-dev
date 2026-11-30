# Minimal neurocad-dev application.
#
# Run:     uvicorn examples.main:app --reload     (from the repo root)
# Test:    curl localhost:8000/health
#          curl localhost:8000/users/hello/Alice

from fastapi import APIRouter
from fastapi.middleware.cors import CORSMiddleware

from neurocad_dev import Module, create_app

# A module is a plain APIRouter wrapped with a name and a mount prefix.
users_router = APIRouter(tags=["users"])


@users_router.get("/hello/{name}")
def hello(name: str) -> dict[str, str]:
    return {"hello": name}


users_module = Module(name="users", router=users_router, prefix="/users")

app = create_app(title="My API", version="1.0.0")
app.include_module(users_module)

app.add_middleware(CORSMiddleware, allow_origins=["*"])
app.get("/health")(lambda: {"ok": True})
