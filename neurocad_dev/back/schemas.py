"""Request/response schemas for the built-in API.

Plain ``BaseModel`` with snake_case names — the UI converts keys once in
``apiClient`` (see ``front/src/lib/api.ts``).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

Role = Literal["admin", "user"]


class PublicProvider(BaseModel):
    provider: str
    title: str
    kind: Literal["oauth", "miniapp"] = "oauth"
    bot_username: str | None = None


class PublicConfig(BaseModel):
    app_title: str
    env: str
    registration_enabled: bool
    email_verification_required: bool
    password_reset_enabled: bool
    captcha: str
    captcha_site_key: str | None = None
    smtp_configured: bool
    social: list[PublicProvider] = Field(default_factory=list)


class CaptchaChallengeOut(BaseModel):
    id: str
    kind: str
    question: str | None = None
    site_key: str | None = None


class LoginIn(BaseModel):
    identifier: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=1024)
    remember: bool = True


class RegisterIn(BaseModel):
    email: str = Field(max_length=320)
    username: str = Field(max_length=32)
    password: str = Field(min_length=1, max_length=1024)
    display_name: str | None = Field(default=None, max_length=120)
    captcha_id: str | None = None
    captcha_answer: str | None = None
    captcha_token: str | None = None


class RegisterOut(BaseModel):
    ok: bool = True
    message: str
    email_sent: bool


class VerifyEmailIn(BaseModel):
    token: str = Field(min_length=8, max_length=200)


class EmailOnlyIn(BaseModel):
    email: str = Field(max_length=320)


class ForgotPasswordIn(BaseModel):
    email: str = Field(max_length=320)
    captcha_id: str | None = None
    captcha_answer: str | None = None
    captcha_token: str | None = None
    captcha_token: str | None = None


class ResetPasswordIn(BaseModel):
    token: str = Field(min_length=8, max_length=200)
    password: str = Field(min_length=1, max_length=1024)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=1024)
    new_password: str = Field(min_length=1, max_length=1024)


class ProfileUpdateIn(BaseModel):
    display_name: str | None = Field(default=None, max_length=120)
    phone: str | None = Field(default=None, max_length=32)
    bio: str | None = Field(default=None, max_length=500)
    locale: str | None = Field(default=None, max_length=10)
    timezone: str | None = Field(default=None, max_length=64)


class AccountUpdateIn(BaseModel):
    email: str | None = Field(default=None, max_length=320)
    username: str | None = Field(default=None, max_length=32)


class SimpleOk(BaseModel):
    ok: bool = True
    message: str = ""


class AdminCreateUserIn(BaseModel):
    email: str = Field(max_length=320)
    username: str = Field(max_length=32)
    password: str = Field(min_length=1, max_length=1024)
    role: Role = "user"


class AdminUpdateUserIn(BaseModel):
    role: Role | None = None
    is_active: bool | None = None
    is_verified: bool | None = None


class AdminResetPasswordOut(BaseModel):
    temporary_password: str


class AdminStatsOut(BaseModel):
    users: int
    active: int
    verified: int
    admins: int
    new7d: int
    social: int = 0


class SocialProviderOut(BaseModel):
    provider: str
    title: str
    kind: Literal["oauth", "miniapp"] = "oauth"
    bot_username: str | None = None


class MaxTokenIn(BaseModel):
    init_data: str = Field(min_length=1, max_length=8192)
    remember: bool = True


class SettingValueOut(BaseModel):
    value: Any = None
    has_value: bool = False
    is_default: bool = False


class SettingsOut(BaseModel):
    # Flat names on purpose: the SPA converts snake_case to camelCase for keys,
    # which would corrupt setting keys such as ``auth.password_min_length``.
    setting_values: dict[str, SettingValueOut]
    setting_definitions: list[dict[str, Any]]
    groups: dict[str, str]


class SettingsUpdateIn(BaseModel):
    values: dict[str, Any]


class SocialIdentityOut(BaseModel):
    provider: str
    title: str
    email: str | None = None
    linked_at: datetime


class PageOut(BaseModel):
    items: list[dict]
    total: int
    limit: int
    offset: int
