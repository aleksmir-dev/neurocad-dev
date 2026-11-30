# Minimal neurocad-dev application.
#
# Run:     uvicorn examples.main:app --reload     (from the repo root)
# Test:    curl localhost:8000/health
#          curl localhost:8000/users/hello/Alice

from fastapi import APIRouter

from neurocad_dev import Module, create_app
from neurocad_dev.utils.cors import setup_cors
from neurocad_dev.utils.lifespan import get_lifespan

# A module is a plain APIRouter wrapped with a name and a mount prefix.
users_router = APIRouter(tags=["users"])


@users_router.get("/hello/{name}")
async def hello(name: str) -> dict[str, str]:
    return {"hello": name}


users_module = Module(name="users", router=users_router, prefix="/users")


async def startup(app) -> None:
    print("startup")


async def shutdown(app) -> None:
    print("shutdown")


app = create_app(
    title="My API",
    version="1.0.0",
    lifespan=get_lifespan(startup, shutdown),
)
app.include_module(users_module)

# Skipped automatically on 127.0.0.1/localhost, enabled on a real host.
setup_cors(app, host="127.0.0.1")

app.get("/health")(lambda: {"ok": True})
