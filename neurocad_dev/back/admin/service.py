# neurocad_dev/back/admin/service.py

"""Administration: user management and statistics (admin role only)."""

from __future__ import annotations

import secrets
from datetime import timedelta
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.types import Integer

from neurocad_dev.back.auth.models import Identity, Profile, User
from neurocad_dev.back.auth.utils import (
    EMAIL_RE,
    USERNAME_RE,
    normalise_email,
    normalise_username,
    utcnow,
)
from neurocad_dev.back.errors import Conflict, ForbiddenAction, ValidationFailed
from neurocad_dev.back.security.passwords import hash_password
from neurocad_dev.back.nav.models import Role
from neurocad_dev.back.settings import AuthSettings
from neurocad_dev.back.social.settings_store import SETTING_DEFS, SettingsStore, overridden_keys
from neurocad_dev.back.users.repository import UserRepository, user_admin

__all__ = ["AdminService"]

_ROLES = ("admin", "user")  # built-in codes; custom roles come from nc_roles
_STATUSES = ("active", "blocked", "unverified")


class AdminService:
    def __init__(self, settings: AuthSettings, session: AsyncSession, nav_id: int = 0) -> None:
        self.settings = settings
        self.session = session
        #: экземпляр webapp (0 — корневой): его пользователи и есть предмет админки
        self.nav_id = int(nav_id)
        self.users = UserRepository(session, self.nav_id)

    # ---- statistics ---------------------------------------------------

    async def stats(self) -> dict[str, int]:
        week_ago = utcnow() - timedelta(days=7)
        row = (
            await self.session.execute(
                select(
                    func.count(User.id),
                    func.coalesce(func.sum(func.cast(User.is_active, Integer)), 0),
                    func.coalesce(func.sum(func.cast(User.is_verified, Integer)), 0),
                    func.coalesce(func.sum(func.cast(User.role == "admin", Integer)), 0),
                ).where(User.nav_id == self.nav_id)
            )
        ).one()
        new7d = (
            await self.session.execute(
                select(func.count(User.id)).where(User.created_at >= week_ago, User.nav_id == self.nav_id)
            )
        ).scalar_one()
        social = (await self.session.execute(select(func.count(Identity.id)))).scalar_one()
        total, active, verified, admins = row
        return {
            "users": int(total or 0),
            "active": int(active or 0),
            "verified": int(verified or 0),
            "admins": int(admins or 0),
            "new7d": int(new7d or 0),
            "social": int(social or 0),
        }

    # ---- listing ------------------------------------------------------

    async def list_users(
        self,
        *,
        search: str = "",
        role: str = "",
        status: str = "",
        limit: int = 20,
        offset: int = 0,
    ) -> tuple[list[dict[str, Any]], int]:
        limit = max(1, min(limit, 200))
        offset = max(0, offset)

        filters: list[Any] = [User.nav_id == self.nav_id]
        joined = False
        if search.strip():
            like = f"%{search.strip().lower()}%"
            joined = True
            filters.append(
                or_(
                    func.lower(User.email).like(like),
                    func.lower(User.username).like(like),
                    func.lower(func.coalesce(Profile.display_name, "")).like(like),
                )
            )
        if role in _ROLES:
            filters.append(User.role == role)
        if status == "active":
            filters.append(User.is_active.is_(True))
        elif status == "blocked":
            filters.append(User.is_active.is_(False))
        elif status == "unverified":
            filters.append(User.is_verified.is_(False))

        count_stmt = select(func.count(User.id))
        data_stmt = select(User)
        if joined:
            count_stmt = count_stmt.join(Profile, Profile.user_id == User.id, isouter=True)
            data_stmt = data_stmt.join(Profile, Profile.user_id == User.id, isouter=True)
        for f in filters:
            count_stmt = count_stmt.where(f)
            data_stmt = data_stmt.where(f)

        total = int((await self.session.execute(count_stmt)).scalar_one())
        rows = (
            (
                await self.session.execute(
                    data_stmt.order_by(User.created_at.desc(), User.id.desc()).limit(limit).offset(offset)
                )
            )
            .scalars()
            .unique()
            .all()
        )
        return [user_admin(u) for u in rows], total

    # ---- mutations ----------------------------------------------------

    async def create_user(
        self, *, email: str, username: str, password: str, role: str = "user"
    ) -> dict[str, Any]:
        if not EMAIL_RE.match(normalise_email(email)):
            raise ValidationFailed("Некорректный email", code="invalid_email")
        if not USERNAME_RE.match(normalise_username(username)):
            raise ValidationFailed(
                "Имя пользователя: 3–32 символа, латиница, цифры, «_» и «-»", code="invalid_username"
            )
        minimum = int(await SettingsStore(self.session, self.settings).get("auth.password_min_length") or 8)
        if len(password) < minimum:
            raise ValidationFailed(
                f"Пароль должен быть не короче {minimum} символов",
                code="weak_password",
            )
        role = await self._checked_role(role)
        user = await self.users.create(
            email=email, username=username, password=password, role=role, verified=True
        )
        from neurocad_dev.back.nav.service import NavService

        await NavService(self.session).ensure_user_folder(user)
        return user_admin(user)

    async def update_user(
        self,
        actor: User,
        user_id: int,
        *,
        role: str | None = None,
        is_active: bool | None = None,
        is_verified: bool | None = None,
    ) -> dict[str, Any]:
        user = await self.users.require(user_id)

        if user.id == actor.id:
            if role is not None and role != actor.role:
                raise ForbiddenAction("Нельзя изменить собственную роль", code="self_role")
            if is_active is False:
                raise ForbiddenAction("Нельзя заблокировать себя", code="self_block")

        if user.is_preset and (role is not None or is_active is not None):
            raise ForbiddenAction(
                "Предустановленному пользователю нельзя сменить роль или заблокировать его",
                code="preset_user",
            )
        if role is not None:
            role = await self._checked_role(role)
            if user.role == "admin" and role != "admin" and await self._is_last_active_admin(user):
                raise Conflict("Нельзя снять роль с последнего администратора", code="last_admin")
            user.role = role
        if is_active is not None:
            if not is_active and user.role == "admin" and await self._is_last_active_admin(user):
                raise Conflict("Нельзя заблокировать последнего администратора", code="last_admin")
            user.is_active = bool(is_active)
        if is_verified is not None:
            user.is_verified = bool(is_verified)

        await self.session.commit()
        await self.session.refresh(user, attribute_names=["profile"])
        return user_admin(user)

    async def delete_user(self, actor: User, user_id: int) -> None:
        user = await self.users.require(user_id)
        if user.is_preset:
            raise ForbiddenAction("Это предустановленный пользователь — удалить нельзя", code="preset_user")
        if user.id == actor.id:
            raise ForbiddenAction("Нельзя удалить свой аккаунт из админки", code="self_delete")
        if user.role == "admin" and await self._is_last_active_admin(user):
            raise Conflict("Нельзя удалить последнего администратора", code="last_admin")
        await self.session.delete(user)
        await self.session.commit()

    async def reset_password(self, user_id: int) -> str:
        """Set a random temporary password and return it (shown to the admin once)."""
        user = await self.users.require(user_id)
        temporary = secrets.token_urlsafe(9)
        user.password_hash = hash_password(temporary)
        user.failed_logins = 0
        await self.session.commit()
        return temporary

    async def _checked_role(self, role: str) -> str:
        """A role must exist; an unknown code is a client error, not a default."""
        role = (role or "user").strip()
        if role in _ROLES:
            return role
        row = (
            await self.session.execute(
                select(Role).where(Role.code == role, Role.is_delete.is_(False))
            )
        ).scalar_one_or_none()
        if row is None:
            raise ValidationFailed("Неизвестная роль", code="invalid_role")
        return role

    # ---- settings (stored in the DB, secrets encrypted) ---------------

    async def settings_view(self) -> dict[str, Any]:
        store = SettingsStore(self.session, self.settings)
        values = await store.public_view()
        groups = values.pop("_groups")
        # Where each value comes from: the database (overrides .env) or .env.
        overrides = await overridden_keys(self.session)
        definitions = [
            {
                "key": d.key,
                "group": d.group,
                "label": d.label,
                "type": d.type,
                "choices": list(d.choices),
                "secret": d.secret,
                "hint": d.hint,
                "overridden": d.key in overrides,
                # never leak a default secret into the browser
                "default": None if d.secret else d.default,
            }
            for d in SETTING_DEFS
        ]
        return {
            # ``setting_values``/``setting_definitions``: the UI's snake→camel mapper
            # must not rewrite setting keys like ``auth.password_min_length``.
            "setting_values": values,
            "setting_definitions": definitions,
            "groups": groups,
        }

    async def update_settings(self, values: dict[str, Any]) -> dict[str, Any]:
        minimum = values.get("auth.password_min_length")
        if minimum is not None:
            try:
                number = int(minimum)
            except (TypeError, ValueError):
                raise ValidationFailed("Минимальная длина пароля — число", code="invalid_value") from None
            if not 6 <= number <= 128:
                raise ValidationFailed("Длина пароля должна быть от 6 до 128", code="invalid_value")
            values["auth.password_min_length"] = number
        model = values.get("llm.model")
        if model is not None and model not in ("deepseek-chat", "deepseek-reasoner"):
            raise ValidationFailed("Неизвестная модель", code="invalid_value")
        key = values.get("llm.api_key")
        if isinstance(key, str):
            # A key pasted with a stray space fails DeepSeek auth with 401 —
            # so trim here once instead of debugging the proxy later.
            values["llm.api_key"] = key.strip()
        await SettingsStore(self.session, self.settings).set_many(values)
        return await self.settings_view()

    async def reset_setting(self, key: str) -> dict[str, Any]:
        await SettingsStore(self.session, self.settings).reset(key)
        return await self.settings_view()

    async def _is_last_active_admin(self, user: User) -> bool:
        if user.role != "admin" or not user.is_active:
            return False
        count = (
            await self.session.execute(
                select(func.count(User.id)).where(User.role == "admin", User.is_active.is_(True))
            )
        ).scalar_one()
        return int(count) <= 1
