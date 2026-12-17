# neurocad_dev/back/settings.py

"""Auth settings — every knob lives in ``.env``.

Naming: the app's ``.env`` uses the familiar names (``SECRET_KEY``,
``DATABASE_URL``, ``SMTP_HOST`` …), so a project configured for other
frameworks keeps working. All fields are optional with safe defaults; only
``SECRET_KEY`` is really required and the app generates one if missing.
"""

from __future__ import annotations

from dataclasses import dataclass

from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

__all__ = ["AuthSettings", "LlmSettings", "SmtpSettings", "normalise_captcha"]


def normalise_captcha(value: str) -> str:
    v = (value or "").strip().lower()
    if v in {"yandex", "yandex.smartcaptcha", "smartcaptcha"}:
        return "yandex"
    if v in {"cloudflare", "turnstile", "cloudflare.turnstile"}:
        return "cloudflare"
    if v in {"math", "none", ""}:
        return v or "math"
    raise ValueError("AUTH_CAPTCHA must be one of: math, yandex, cloudflare, none")


@dataclass(slots=True)
class SmtpSettings:
    host: str = ""
    port: int = 587
    user: str = ""
    password: str = ""
    from_email: str = ""
    from_name: str = "neurocad-dev"
    use_tls: bool = True
    timeout: float = 15.0

    @property
    def configured(self) -> bool:
        return bool(self.host and self.from_email)

    @property
    def sender(self) -> str:
        return f'"{self.from_name}" <{self.from_email}>' if self.from_name else self.from_email


@dataclass(slots=True)
class LlmSettings:
    """Upstream LLM the platform and its modules proxy to (``llm.*`` settings)."""

    api_key: str = ""
    model: str = "deepseek-chat"
    base_url: str = "https://api.deepseek.com"

    @property
    def configured(self) -> bool:
        return bool(self.api_key)

    @property
    def anthropic_base(self) -> str:
        """Where an Anthropic-compatible ``/anthropic/v1/...`` path lives."""
        return f"{self.base_url.rstrip('/')}/anthropic"


class AuthSettings(BaseSettings):
    """Built-in authentication and administration settings."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore", case_sensitive=False)

    # --- app -----------------------------------------------------------
    app_title: str = Field(default="neurocad-dev", validation_alias="APP_TITLE")
    env: str = Field(default="dev", validation_alias="ENV")

    # --- secrets -------------------------------------------------------
    secret_key: str = Field(
        default="",
        validation_alias="SECRET_KEY",
        description="JWT signing key; an ephemeral one is generated when empty",
    )

    # --- database ------------------------------------------------------
    database_url: str = Field(default="", validation_alias="DATABASE_URL")

    # --- registration / verification ----------------------------------
    registration_enabled: bool = Field(default=True, validation_alias="AUTH_REGISTRATION_ENABLED")
    email_verification: bool = Field(default=True, validation_alias="AUTH_EMAIL_VERIFICATION")
    password_reset_enabled: bool = Field(default=True, validation_alias="AUTH_PASSWORD_RESET_ENABLED")
    password_min_length: int = Field(default=8, validation_alias="AUTH_PASSWORD_MIN_LENGTH")

    # --- superadmin (created on first start) --------------------------
    superadmin_email: str = Field(default="", validation_alias="SUPERADMIN_EMAIL")
    superadmin_username: str = Field(default="admin", validation_alias="SUPERADMIN_USERNAME")
    superadmin_password: str = Field(default="", validation_alias="SUPERADMIN_PASSWORD")

    # --- sessions ------------------------------------------------------
    access_token_minutes: int = Field(default=60, validation_alias="AUTH_ACCESS_TOKEN_MINUTES")
    remember_days: int = Field(default=30, validation_alias="AUTH_REMEMBER_DAYS")
    cookie_name: str = Field(default="nc_session", validation_alias="AUTH_COOKIE_NAME")
    cookie_secure: bool = Field(default=False, validation_alias="AUTH_COOKIE_SECURE")
    cookie_domain: str | None = Field(default=None, validation_alias="AUTH_COOKIE_DOMAIN")

    # --- captcha -------------------------------------------------------
    captcha: str = Field(default="math", validation_alias=AliasChoices("AUTH_CAPTCHA", "captcha"))
    captcha_math_ttl: int = Field(default=600, validation_alias="AUTH_CAPTCHA_MATH_TTL")
    yandex_site_key: str = Field(default="", validation_alias="YANDEX_CAPTCHA_SITE_KEY")
    yandex_server_key: str = Field(default="", validation_alias="YANDEX_CAPTCHA_SERVER_KEY")
    turnstile_site_key: str = Field(default="", validation_alias="TURNSTILE_SITE_KEY")
    turnstile_secret_key: str = Field(default="", validation_alias="TURNSTILE_SECRET_KEY")

    # --- urls ----------------------------------------------------------
    base_url: str = Field(default="", validation_alias="BASE_URL")

    # --- приложения (экземпляры webapp) --------------------------------
    #: по умолчанию выключено: каркас — одно приложение (корневой webapp),
    #: модуль webapp не предлагается для карточек и не принимается сервером.
    #: Включается владельцем установки в .env.
    app_provider: bool = Field(default=False, validation_alias="APP_PROVIDER")

    # --- rate limits (attempts / window seconds) -----------------------
    login_rate_limit: int = Field(default=10, validation_alias="AUTH_LOGIN_RATE_LIMIT")
    login_rate_window: int = Field(default=300, validation_alias="AUTH_LOGIN_RATE_WINDOW")
    mail_rate_limit: int = Field(default=3, validation_alias="AUTH_MAIL_RATE_LIMIT")
    mail_rate_window: int = Field(default=900, validation_alias="AUTH_MAIL_RATE_WINDOW")

    # --- SMTP ----------------------------------------------------------
    smtp_host: str = Field(default="", validation_alias="SMTP_HOST")
    smtp_port: int = Field(default=587, validation_alias="SMTP_PORT")
    smtp_user: str = Field(default="", validation_alias="SMTP_USER")
    smtp_password: str = Field(default="", validation_alias="SMTP_PASSWORD")
    smtp_from_email: str = Field(default="", validation_alias="SMTP_FROM_EMAIL")
    smtp_from_name: str = Field(default="neurocad-dev", validation_alias="SMTP_FROM_NAME")
    smtp_tls: bool = Field(default=True, validation_alias="SMTP_TLS")
    smtp_timeout: float = Field(default=15.0, validation_alias="SMTP_TIMEOUT")
    #: публичный адрес сайта для ссылок в письмах и OAuth-редиректов
    #: (настройка app.base_url; BASE_URL занят адресом LLM API)
    app_base_url: str = Field(default="", validation_alias="APP_BASE_URL")
    #: показывать ли гостю навигатор (каталог). По умолчанию да; проект может
    #: выключить (APP_GUEST_NAV=false) — тогда гостя встречают посадочные
    #: страницы (htmlpage) и навигатор гостю недоступен.
    guest_nav: bool = Field(default=True, validation_alias="APP_GUEST_NAV")
    #: куда уводить вошедшего пользователя с главной («/»): путь модуля,
    #: например ``/assistent``. Пусто — главная как раньше (навигатор).
    home_path: str = Field(default="", validation_alias="APP_HOME_PATH")

    # --- llm (chat and anything else proxied to the model) -------------
    deepseek_api_key: str = Field(default="", validation_alias="DEEPSEEK_API_KEY")
    deepseek_model: str = Field(default="deepseek-chat", validation_alias="DEEPSEEK_MODEL")
    deepseek_base_url: str = Field(default="https://api.deepseek.com", validation_alias="DEEPSEEK_BASE_URL")

    @field_validator("captcha")
    @classmethod
    def _captcha(cls, value: str) -> str:
        return normalise_captcha(value)

    @property
    def llm(self) -> LlmSettings:
        return LlmSettings(
            api_key=self.deepseek_api_key,
            model=self.deepseek_model,
            base_url=self.deepseek_base_url,
        )

    @property
    def smtp(self) -> SmtpSettings:
        return SmtpSettings(
            host=self.smtp_host,
            port=self.smtp_port,
            user=self.smtp_user,
            password=self.smtp_password,
            from_email=self.smtp_from_email or self.smtp_user,
            from_name=self.smtp_from_name,
            use_tls=self.smtp_tls,
            timeout=self.smtp_timeout,
        )

    @property
    def verification_required(self) -> bool:
        """Email confirmation is asked only when mail can actually be sent."""
        return self.email_verification and self.smtp.configured
