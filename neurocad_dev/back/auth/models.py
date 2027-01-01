# neurocad_dev/back/auth/models.py

"""Built-in tables: users, profiles, sessions, one-time tokens, captcha, socials."""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from neurocad_dev.db.base import Base, TimestampMixin
from neurocad_dev.db.types import BIGINT_COMPAT

__all__ = [
    "User",
    "Profile",
    "UserSession",
    "ActionToken",
    "CaptchaChallenge",
    "Identity",
    "OAuthState",
    "SettingOverride",
]


def utcnow() -> datetime:
    return datetime.now(UTC)


class User(TimestampMixin, Base):
    """Пользователь экземпляра webapp. ``nav_id`` = id карточки webapp
    (0 — корневой/платформенный webapp): у каждого экземпляра свои люди,
    email/username уникальны в рамках экземпляра."""

    __tablename__ = "nc_users"
    __table_args__ = (
        Index("uq_nc_users_nav_email", "nav_id", "email", unique=True),
        Index("uq_nc_users_nav_username", "nav_id", "username", unique=True),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    #: экземпляр webapp, которому принадлежит пользователь (0 — корневой)
    nav_id: Mapped[int] = mapped_column(Integer, default=0, index=True, nullable=False)
    email: Mapped[str] = mapped_column(String(320), index=True, nullable=False)
    username: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    # Null for social accounts that have not set a password yet.
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    role: Mapped[str] = mapped_column(String(16), default="user", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    #: предустановленный пользователь (admin / guest): не удаляется и не
    #: редактируется по роли/активности
    is_preset: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    failed_logins: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    profile: Mapped["Profile"] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan", lazy="selectin"
    )
    identities: Mapped[list["Identity"]] = relationship(
        back_populates="user", cascade="all, delete-orphan", lazy="selectin"
    )

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    @property
    def has_password(self) -> bool:
        return bool(self.password_hash)

    def __repr__(self) -> str:  # pragma: no cover - debug helper
        return f"<User {self.id} {self.email}>"


class Profile(TimestampMixin, Base):
    __tablename__ = "nc_profiles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_COMPAT,
        ForeignKey("nc_users.id", ondelete="CASCADE"),
        unique=True,
        index=True,
        nullable=False,
    )
    display_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    bio: Mapped[str | None] = mapped_column(Text, nullable=True)
    locale: Mapped[str] = mapped_column(String(10), default="ru", nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    #: персональная стартовая страница вошедшего (напр. /core/<модуль>/<navId>); пусто — app.home_path / навигатор
    home_path: Mapped[str | None] = mapped_column(String(255), nullable=True)

    user: Mapped[User] = relationship(back_populates="profile")


class UserSession(Base):
    """Server-side session: lets us revoke a JWT before it expires."""

    __tablename__ = "nc_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_COMPAT,
        ForeignKey("nc_users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    #: экземпляр webapp (дублирует User.nav_id — для быстрых выборок входа)
    nav_id: Mapped[int] = mapped_column(Integer, default=0, index=True, nullable=False)
    user_agent: Mapped[str | None] = mapped_column(String(255), nullable=True)
    ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    provider: Mapped[str] = mapped_column(String(20), default="password", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ActionToken(Base):
    """One-time tokens: email verification, password reset, email change."""

    __tablename__ = "nc_action_tokens"
    __table_args__ = (UniqueConstraint("token_hash", name="uq_nc_action_tokens_hash"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_COMPAT,
        ForeignKey("nc_users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    kind: Mapped[str] = mapped_column(String(32), nullable=False)  # verify_email | reset_password
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    payload: Mapped[str | None] = mapped_column(String(320), nullable=True)  # e.g. a new email
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CaptchaChallenge(Base):
    """Math captcha: the answer never leaves the server in clear text."""

    __tablename__ = "nc_captcha"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    answer_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    solved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Identity(Base):
    """A social account linked to a user (yandex, vk, sber, mail, max)."""

    __tablename__ = "nc_identities"
    __table_args__ = (
        UniqueConstraint("provider", "subject", name="uq_nc_identities_provider_subject"),
        UniqueConstraint("provider", "user_id", name="uq_nc_identities_provider_user"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BIGINT_COMPAT,
        ForeignKey("nc_users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    provider: Mapped[str] = mapped_column(String(20), nullable=False)
    subject: Mapped[str] = mapped_column(String(128), nullable=False)
    email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    display_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped[User] = relationship(back_populates="identities")


class OAuthState(Base):
    """Pending social login: CSRF state, PKCE verifier, where to return afterwards."""

    __tablename__ = "nc_oauth_states"

    state: Mapped[str] = mapped_column(String(64), primary_key=True)
    provider: Mapped[str] = mapped_column(String(20), nullable=False)
    code_verifier: Mapped[str | None] = mapped_column(String(128), nullable=True)
    code_challenge: Mapped[str | None] = mapped_column(String(128), nullable=True)
    device_id: Mapped[str | None] = mapped_column(String(128), nullable=True)  # VK ID
    nonce: Mapped[str | None] = mapped_column(String(64), nullable=True)  # OIDC (Sber ID)
    next_path: Mapped[str] = mapped_column(String(512), default="/", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class SettingOverride(Base):
    """Admin-editable settings that beat .env values (secrets are encrypted)."""

    __tablename__ = "nc_settings"

    #: экземпляр webapp (0 — корневой): у каждого экземпляра свои настройки
    nav_id: Mapped[int] = mapped_column(Integer, primary_key=True, default=0, nullable=False)
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_secret: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
