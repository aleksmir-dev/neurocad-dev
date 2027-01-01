# neurocad_dev/back/schemas.py

"""Request/response schemas for the built-in API.

Plain ``BaseModel`` with snake_case names — the UI converts keys once in
``apiClient`` (see ``front/src/lib/api.ts``).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

#: A role *code*: the built-in ``admin``/``user``/``guest`` or a custom role.
RoleCode = str



class ProviderField(BaseModel):
    name: str
    label: str = ""
    type: str = "text"


class AuthMethodOut(BaseModel):
    """A custom auth method as the login page sees it (never secrets)."""

    name: str
    title: str
    description: str = ""
    kind: Literal["password", "oauth", "miniapp"] = "password"
    fields: list[ProviderField] = Field(default_factory=list)
    start_url: str | None = None
    options: dict[str, Any] = Field(default_factory=dict)


class ProviderLoginIn(BaseModel):
    #: whatever the provider's fields produced (login/password, ticket, code…)
    payload: dict[str, Any] = Field(default_factory=dict)
    remember: bool = True


class PublicConfig(BaseModel):
    app_title: str
    env: str
    registration_enabled: bool
    email_verification_required: bool
    password_reset_enabled: bool
    captcha: str
    captcha_site_key: str | None = None
    smtp_configured: bool
    #: modules the current viewer may put on a card (superadmin: all present ones)
    modules: list[dict[str, Any]] = Field(default_factory=list)
    #: scripts to load for *other* module roots (plugins installed separately):
    #: ``{"core": "/plugin/ui.js"}`` — the UI registers those modules at start
    ui_entries: list[dict[str, str]] = Field(default_factory=list)
    #: custom auth methods registered by project modules, in priority order
    providers: list[AuthMethodOut] = Field(default_factory=list)
    #: тексты правовых документов подвала (/legal/:doc), задаёт владелец
    legal: dict[str, str] = Field(default_factory=dict)
    #: чат-ассистент (техподдержка) доступен гостю без входа (настройка chat.guest_chat)
    chat_guest_enabled: bool = False


class CaptchaChallengeOut(BaseModel):
    id: str
    kind: str
    question: str | None = None
    site_key: str | None = None


class LoginIn(BaseModel):
    identifier: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=1024)
    remember: bool = True
    # Капча при входе — как при регистрации (math: id + answer; yandex/cloudflare: token)
    captcha_id: str | None = None
    captcha_answer: str | None = None
    captcha_token: str | None = None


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
    #: персональная стартовая страница (путь в приложении, напр. /core/<модуль>/<navId>)
    home_path: str | None = Field(default=None, max_length=255)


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
    role: RoleCode = Field(default="user", min_length=2, max_length=32)


class AdminUpdateUserIn(BaseModel):
    role: RoleCode | None = Field(default=None, min_length=2, max_length=32)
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


# ---- navigation -------------------------------------------------------


class NavNodeOut(BaseModel):
    id: int
    user_id: int
    parent_id: int | None = None
    module: str | None = None
    #: ``card`` / ``folder``. The two legacy names are accepted **on read** only:
    #: a database that has not run ``neurocad-dev migrate`` yet must keep
    #: rendering (the migration rewrites the stored values), not fail validation.
    card_type: Literal["card", "folder", "module", "link"]
    name: str
    description: str | None = None
    icon: str | None = None
    sort_order: int
    is_shared: bool
    #: пространство навигатора: "shared" | "personal" (при space=all — какое из них)
    space: str | None = None
    #: адрес карточки-статьи: /page/<slug> (напр. 20261207/024053)
    slug: str | None = None
    #: домен ветки (п.13): домен 2/3 уровня открывает ветку как сайт
    domain: str | None = None
    domain_status: str | None = None
    domain_checked_at: str | None = None
    #: системный узел (папка «Пользователи», папка пользователя) — не удаляется
    is_system: bool = False
    system_key: str | None = None
    shared_root_id: int | None = None
    config: dict[str, Any] = Field(default_factory=dict)
    can_edit: bool = False
    is_owner: bool = False
    children: list[dict[str, Any]] | None = None
    #: breadcrumbs from the root to this node, oldest first
    path: list[dict[str, Any]] | None = None


class NavTreeOut(BaseModel):
    space: Literal["personal", "shared", "all"]
    #: switches the UI may show — empty for a guest
    spaces: list[str]
    is_guest: bool
    items: list[NavNodeOut]
    #: домен ветки, если каталог открыт по Host (п.13)
    domain: str | None = None
    root_id: int | None = None
    #: имя корня-сайта (для webapp-домена: имя экземпляра)
    root_name: str | None = None
    #: стартовая карточка экземпляра webapp (что открывать на "/" домена)
    landing_nav_id: int | None = None
    landing_module: str | None = None


class NavCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    module: str | None = Field(default=None, max_length=128)
    parent_id: int | None = None
    card_type: Literal["card", "folder"] = "card"
    description: str | None = Field(default=None, max_length=2000)
    icon: str | None = Field(default=None, max_length=64)
    config: dict[str, Any] | None = None
    sort_order: int | None = None
    #: адрес карточки-статьи: /page/<slug> (напр. 20261207/024053)
    slug: str | None = Field(default=None, max_length=64)


class NavUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=128)
    description: str | None = Field(default=None, max_length=2000)
    icon: str | None = Field(default=None, max_length=64)
    config: dict[str, Any] | None = None
    sort_order: int | None = None
    parent_id: int | None = None
    card_type: Literal["card", "folder"] | None = None
    #: адрес карточки-статьи: /page/<slug> (пустая строка/None снимает)
    slug: str | None = Field(default=None, max_length=64)


class NavReorderIn(BaseModel):
    """``/nav/{id}/reorder``: куда переставить карточку среди соседей."""

    direction: Literal["up", "down"]


class NavMoveIn(BaseModel):
    """``/nav/{id}/move``: the only field that matters is the new parent.

    ``null`` moves the card to the top level; otherwise it must be a folder
    the viewer owns. The node itself is untouched apart from its place.
    """

    parent_id: int | None = None


class NavFolderOut(BaseModel):
    """One entry of the "move to…" select: a folder and how deep it sits."""

    id: int
    name: str
    depth: int


class NavCardRoleIn(BaseModel):
    """Роль, которой открывается карточка-экземпляр."""

    role: str = Field(min_length=1, max_length=32)
    can_read: bool = True
    can_write: bool = False


class NavShareIn(BaseModel):
    shared: bool


class ModuleOut(BaseModel):
    name: str
    title: str
    version: str
    description: str | None = None
    is_present: bool
    #: встроенный/неудаляемый модуль (webapp: без него нет платформы)
    is_system: bool = False
    #: модуль из библиотеки neurocad-dev (blog, catalog, htmltemplate, webapp)
    is_builtin: bool = False
    #: декларация меню модуля (одинакова для всех экземпляров)
    menu: list[dict[str, object]] | None = None


class RoleRightIn(BaseModel):
    module: str = Field(min_length=1, max_length=128)
    can_read: bool = True
    can_write: bool = False


class RoleOut(BaseModel):
    id: int
    code: str
    title: str
    is_system: bool
    rights: list[dict[str, Any]] = Field(default_factory=list)


class RoleCreateIn(BaseModel):
    code: str = Field(min_length=2, max_length=32, pattern=r"^[a-z][a-z0-9_-]*$")
    title: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)


class RoleUpdateIn(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)


class TrashOut(BaseModel):
    items: list[dict[str, Any]]
