# neurocad_dev/back/users/repository.py

"""Users: lookups, creation, updates, serialisation."""

from __future__ import annotations

from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import Profile, User
from neurocad_dev.back.auth.utils import normalise_email, normalise_username
from neurocad_dev.back.errors import Conflict, NotFound, ValidationFailed
from neurocad_dev.back.security.passwords import hash_password

__all__ = ["UserRepository", "user_public", "user_admin"]


class UserRepository:
    """Пользователи экземпляра webapp (``nav_id``; 0 — корневой/платформенный).

    email/username уникальны в рамках экземпляра, поэтому все поиски и
    проверки занятости идут с фильтром по ``nav_id``.
    """

    def __init__(self, session: AsyncSession, nav_id: int = 0) -> None:
        self.session = session
        self.nav_id = int(nav_id)

    # ---- queries -----------------------------------------------------

    async def by_id(self, user_id: int) -> User | None:
        return await self.session.get(User, user_id)

    async def by_email(self, email: str) -> User | None:
        stmt = select(User).where(User.nav_id == self.nav_id, User.email == normalise_email(email))
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def by_username(self, username: str) -> User | None:
        stmt = select(User).where(
            User.nav_id == self.nav_id, func.lower(User.username) == normalise_username(username).lower()
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def by_identifier(self, identifier: str) -> User | None:
        value = identifier.strip()
        stmt = select(User).where(
            User.nav_id == self.nav_id,
            or_(User.email == normalise_email(value), func.lower(User.username) == value.lower()),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def require(self, user_id: int) -> User:
        user = await self.by_id(user_id)
        if user is None:
            raise NotFound("Пользователь не найден")
        return user

    async def exists(self, *, email: str, username: str) -> tuple[bool, bool]:
        return (
            await self.by_email(email) is not None,
            await self.by_username(username) is not None,
        )

    async def count(self) -> int:
        stmt = select(func.count(User.id)).where(User.nav_id == self.nav_id)
        return int((await self.session.execute(stmt)).scalar_one())

    # ---- writes ------------------------------------------------------

    async def create(
        self,
        *,
        email: str,
        username: str,
        password: str,
        role: str = "user",
        verified: bool = False,
        display_name: str | None = None,
        commit: bool = True,
    ) -> User:
        email_taken, username_taken = await self.exists(email=email, username=username)
        if email_taken:
            raise Conflict("Этот email уже зарегистрирован", code="email_taken")
        if username_taken:
            raise Conflict("Это имя пользователя занято", code="username_taken")

        user = User(
            nav_id=self.nav_id,
            email=normalise_email(email),
            username=normalise_username(username),
            password_hash=hash_password(password),
            role=role,
            is_verified=verified,
        )
        user.profile = Profile(display_name=display_name)
        self.session.add(user)
        if commit:
            await self.session.commit()
            await self.session.refresh(user)
        return user


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


def user_public(user: User) -> dict[str, Any]:
    profile = user.profile
    return {
        "id": user.id,
        "email": user.email,
        "username": user.username,
        "role": user.role,
        #: экземпляр webapp, которому принадлежит пользователь (0 — корневой)
        "nav_id": int(getattr(user, "nav_id", 0) or 0),
        "is_active": user.is_active,
        "is_verified": user.is_verified,
        "has_password": bool(user.password_hash),
        "identities": [
            {
                "provider": identity.provider,
                "email": identity.email,
                "linked_at": _iso(identity.created_at),
            }
            for identity in sorted(user.identities, key=lambda item: item.created_at)
        ],
        "created_at": _iso(user.created_at),
        "last_login_at": _iso(user.last_login_at),
        "profile": {
            "display_name": profile.display_name if profile else None,
            "phone": profile.phone if profile else None,
            "bio": profile.bio if profile else None,
            "locale": profile.locale if profile else "ru",
            "timezone": profile.timezone if profile else "UTC",
            "home_path": getattr(profile, "home_path", None) if profile else None,
        },
    }


def user_admin(user: User) -> dict[str, Any]:
    """Same shape as :func:`user_public` + признак предустановленного."""
    data = user_public(user)
    data["is_preset"] = bool(getattr(user, "is_preset", False))
    return data
