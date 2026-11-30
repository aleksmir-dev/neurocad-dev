# Minimal neurocad-dev application in a single file — no template, no generator.
#
# Run:   uvicorn examples.main:app --reload
# Try:   curl localhost:8000/health
#        curl localhost:8000/users/1
#        curl localhost:8000/users/99            -> 404 JSON from AppError
#        TOKEN=$(curl -s localhost:8000/token | python -c "import sys,json;print(json.load(sys.stdin)['access_token'])")
#        curl -H "Authorization: Bearer $TOKEN" "localhost:8000/users/1/private?user_id=1"

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Mapped, mapped_column

from neurocad_dev import Module, create_app
from neurocad_dev.core.dependencies import BearerAuth, CurrentUser
from neurocad_dev.core.errors import NotFoundError, register_exception_handlers
from neurocad_dev.db.base import Base, TimestampMixin
from neurocad_dev.utils.cors import setup_cors
from neurocad_dev.utils.security import create_access_token

SECRET = "demo-secret-key-0123456789-0123456789"
auth = BearerAuth(SECRET)

USERS = {1: "Alice", 2: "Bob"}


# ---- a business module: router + name, mounted by the app ----------------
users = APIRouter(prefix="/users", tags=["users"])


@users.get("/{user_id}/private")
async def private(user_id: int, user: CurrentUser = Depends(auth.require)) -> dict[str, str]:
    """Requires a valid JWT; answers 401 otherwise."""
    return {"viewer": user.subject, "name": USERS.get(user_id, "unknown")}


@users.get("/{user_id}")
async def get_user(user_id: int) -> dict[str, str]:
    try:
        return {"name": USERS[user_id]}
    except KeyError:
        raise NotFoundError(f"user {user_id} not found") from None


# ---- application ---------------------------------------------------------
app = create_app(title="My API", version="1.0.0")
app.include_module(Module(name="users", router=users))

setup_cors(app, host="127.0.0.1")  # no CORS middleware on localhost
register_exception_handlers(app)  # AppError -> JSON {"detail": ...}


@app.get("/health")
async def health() -> dict[str, bool]:
    return {"ok": True}


@app.get("/token")
async def token(subject: str = "demo") -> dict[str, str]:
    """Test helper: mint an access token for /users/1/private."""
    return {"access_token": create_access_token(subject, SECRET, expires_in=3600)}


# ---- persistence: subclass the library base ------------------------------
class Audit(TimestampMixin, Base):
    __tablename__ = "audit"

    id: Mapped[int] = mapped_column(primary_key=True)
    action: Mapped[str]
