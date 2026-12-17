# neurocad_dev/back/social/settings_store.py

"""Admin-editable settings stored in the database.

Two layers, highest priority first:

1. ``nc_settings`` table — what an administrator saved in the UI;
2. ``.env`` (``AuthSettings``) — deployment defaults.

Secrets (client secrets, SMTP password) are encrypted with Fernet using a key
derived from ``SECRET_KEY``; the API never returns them in clear text, only a
``has_value`` flag.
"""

from __future__ import annotations

import base64
import hashlib
import logging
from dataclasses import dataclass
from typing import Any

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import SettingOverride
from neurocad_dev.back.settings import AuthSettings, SmtpSettings
from neurocad_dev.back.social.providers import PROVIDERS, SocialProvider, provider_spec

__all__ = ["SettingDef", "SettingsStore", "SETTING_DEFS", "definitions", "overridden_keys"]

logger = logging.getLogger("neurocad_dev.settings")

BOOL = "bool"
STR = "str"
TEXT = "text"
INT = "int"
CHOICE = "choice"


@dataclass(frozen=True, slots=True)
class SettingDef:
    key: str
    group: str
    label: str
    type: str
    default: Any = None
    choices: tuple[str, ...] = ()
    secret: bool = False
    env: str = ""
    hint: str = ""


def _provider_defs() -> tuple[SettingDef, ...]:
    out: list[SettingDef] = []
    for name, spec in PROVIDERS.items():
        g = f"social.{name}"
        out.append(
            SettingDef(f"social.{name}.enabled", g, "Включить вход", BOOL, False, env=spec.env_enabled)
        )
        if spec.oidc_discovery:
            out.append(SettingDef(f"social.{name}.discovery_url", g, "URL OIDC-конфигурации", STR, spec.oidc_discovery, env=""))
        else:
            out.append(SettingDef(f"social.{name}.authorize_url", g, "URL авторизации", STR, spec.authorize_url))
            out.append(SettingDef(f"social.{name}.token_url", g, "URL получения токена", STR, spec.token_url))
            out.append(SettingDef(f"social.{name}.userinfo_url", g, "URL профиля", STR, spec.userinfo_url))
        out.append(SettingDef(f"social.{name}.client_id", g, "Client ID", STR, ""))
        out.append(SettingDef(f"social.{name}.client_secret", g, "Client Secret", STR, "", secret=True))
        out.append(SettingDef(f"social.{name}.scope", g, "Scope", STR, spec.scope))
        out.append(SettingDef(f"social.{name}.allowed_emails", g, "Разрешённые email (через запятую)", STR, ""))
        out.append(
            SettingDef(
                f"social.{name}.allowed_domains",
                g,
                "Разрешённые домены (через запятую)",
                STR,
                "",
                hint="пусто — любой домен; @company.ru — только свои",
            )
        )
    return tuple(out)


BASE_DEFS: tuple[SettingDef, ...] = (
    # --- access ---------------------------------------------------------
    SettingDef("auth.registration_enabled", "auth", "Открыта регистрация", BOOL, True, env="AUTH_REGISTRATION_ENABLED"),
    SettingDef("auth.email_verification", "auth", "Требовать подтверждение email", BOOL, True, env="AUTH_EMAIL_VERIFICATION"),
    SettingDef("auth.password_reset_enabled", "auth", "Восстановление пароля", BOOL, True, env="AUTH_PASSWORD_RESET_ENABLED"),
    SettingDef("auth.password_min_length", "auth", "Минимальная длина пароля", INT, 8, env="AUTH_PASSWORD_MIN_LENGTH"),
    SettingDef("auth.captcha.kind", "auth", "Капча", CHOICE, "math", choices=("math", "yandex", "cloudflare", "none"), env="captcha"),
    SettingDef("auth.captcha_yandex_site_key", "auth", "Yandex SmartCaptcha: site key", STR, "", env="yandex_site_key"),
    SettingDef("auth.captcha_yandex_server_key", "auth", "Yandex SmartCaptcha: server key", STR, "", secret=True, env="yandex_server_key"),
    SettingDef("auth.captcha_turnstile_site_key", "auth", "Turnstile: site key", STR, "", env="turnstile_site_key"),
    SettingDef("auth.captcha_turnstile_secret", "auth", "Turnstile: secret key", STR, "", secret=True, env="turnstile_secret_key"),
    # --- sessions -------------------------------------------------------
    SettingDef("auth.access_token_minutes", "sessions", "Срок сессии, минут", INT, 60, env="AUTH_ACCESS_TOKEN_MINUTES"),
    SettingDef("auth.remember_days", "sessions", "Срок с «запомнить», дней", INT, 30, env="AUTH_REMEMBER_DAYS"),
    SettingDef("auth.cookie_secure", "sessions", "Cookie только по HTTPS", BOOL, False, env="AUTH_COOKIE_SECURE"),
    SettingDef("auth.login_rate_limit", "sessions", "Попыток входа в окне", INT, 10, env="AUTH_LOGIN_RATE_LIMIT"),
    SettingDef("auth.login_rate_window", "sessions", "Окно лимита, секунд", INT, 300, env="AUTH_LOGIN_RATE_WINDOW"),
    # --- smtp -----------------------------------------------------------
    SettingDef("smtp.host", "smtp", "SMTP-сервер", STR, "", env="SMTP_HOST"),
    SettingDef("smtp.port", "smtp", "Порт", INT, 587, env="SMTP_PORT"),
    SettingDef("smtp.user", "smtp", "Пользователь", STR, "", env="SMTP_USER"),
    SettingDef("smtp.password", "smtp", "Пароль", STR, "", secret=True, env="SMTP_PASSWORD"),
    SettingDef("smtp.from_email", "smtp", "Адрес отправителя", STR, "", env="SMTP_FROM_EMAIL"),
    SettingDef("smtp.from_name", "smtp", "Имя отправителя", STR, "neurocad-dev", env="SMTP_FROM_NAME"),
    SettingDef("smtp.tls", "smtp", "STARTTLS", BOOL, True, env="SMTP_TLS"),
    SettingDef("app.base_url", "smtp", "Адрес сайта для ссылок в письмах", STR, "", env="app_base_url"),
    SettingDef(
        "app.guest_nav", "app", "Гостю доступен навигатор (каталог)", BOOL, True,
        env="guest_nav",
        hint="выключено — гостя встречают посадочные страницы (HTML-страницы), навигатор гостю недоступен",
    ),
    SettingDef(
        "app.home_path", "app", "Домашняя страница вошедшего (путь модуля)", STR, "",
        env="home_path",
        hint="с главной «/» вошедшего уводит сюда, напр. /assistent; пусто — навигатор",
    ),
    # --- llm (used by the optional starter: chat) ---------------------
    SettingDef(
        "llm.api_key",
        "llm",
        "DeepSeek API-ключ",
        STR,
        "",
        secret=True,
        env="deepseek_api_key",
        hint="общий ключ сервера; пользователи своих ключей не вводят",
    ),
    SettingDef(
        "llm.model",
        "llm",
        "Модель",
        CHOICE,
        "deepseek-chat",
        choices=("deepseek-chat", "deepseek-reasoner"),
        hint="deepseek-chat — быстрая; deepseek-reasoner — рассуждающая",
        env="deepseek_model",
    ),
    SettingDef(
        "llm.base_url",
        "llm",
        "Адрес API модели",
        STR,
        "https://api.deepseek.com",
        env="deepseek_base_url",
        hint="DeepSeek или совместимый сервер (OpenAI/Anthropic-совместимый)",
    ),
    # --- legal: тексты документов подвала (/legal/:doc) ----------------
    SettingDef("legal.privacy", "legal", "Политика конфиденциальности", TEXT, "",
               hint="текст страницы /legal/privacy; пусто — каркас"),
    SettingDef("legal.terms", "legal", "Пользовательское соглашение", TEXT, "",
               hint="текст страницы /legal/terms"),
    SettingDef("legal.rules", "legal", "Правила использования", TEXT, "",
               hint="текст страницы /legal/rules"),
    SettingDef("legal.contacts", "legal", "Контакты", TEXT, "",
               hint="текст страницы /legal/contacts"),
    # --- caddy: домены веток навигатора (п.13) ---------------------------
    SettingDef(
        "caddy.api_url",
        "caddy",
        "Caddy Admin API",
        STR,
        "http://127.0.0.1:2019",
        hint="Адрес Admin API Caddy; по нему добавляются маршруты подтверждённых доменов",
    ),
    SettingDef(
        "caddy.upstream",
        "caddy",
        "Upstream для доменов",
        STR,
        "127.0.0.1:8000",
        hint="Куда Caddy проксирует домен ветки (host:port этого сервиса)",
    ),
    SettingDef(
        "caddy.apex",
        "caddy",
        "Апекс для wildcard (запасной путь)",
        STR,
        "",
        hint="Если Admin API недоступен: *.<апекс> → сервис вписывается в Caddyfile",
    ),
    SettingDef(
        "caddy.caddyfile",
        "caddy",
        "Путь к Caddyfile",
        STR,
        "",
        hint="Необязательно: файл, в который пишется wildcard-блок при недоступном Admin API",
    ),
    SettingDef(
        "llm.system_prompt",
        "llm",
        "Системная подсказка ассистента",
        STR,
        "",
        hint="контекст, который получает ассистент платформы в каждом чате; пусто — без подсказки",
    ),
)

SETTING_DEFS: tuple[SettingDef, ...] = BASE_DEFS + _provider_defs()
_BY_KEY: dict[str, SettingDef] = {d.key: d for d in SETTING_DEFS}

GROUP_TITLES = {
    "app": "Сайт",
    "auth": "Регистрация и защита",
    "sessions": "Сессии и лимиты",
    "smtp": "Почта",
    "llm": "ИИ",
    "legal": "Правовые документы",
    "caddy": "Домены и Caddy",
    "social.yandex": "Яндекс",
    "social.vk": "VK ID",
    "social.sber": "Сбер ID",
    "social.mail": "Mail.ru",
    "social.max": "MAX",
}


#: Setting field -> attribute on ``AuthSettings`` (most aliases differ from it,
#: which is why ``env`` names the attribute, not the variable).
_ALIAS_FIELDS = {
    "captcha": "captcha",
    "yandex_captcha_site_key": "yandex_site_key",
    "yandex_captcha_server_key": "yandex_server_key",
    "turnstile_site_key": "turnstile_site_key",
    "turnstile_secret_key": "turnstile_secret_key",
}


def definitions() -> tuple[SettingDef, ...]:
    return SETTING_DEFS


def _env_value(settings: AuthSettings, field: str) -> Any:
    """Value from ``.env``; ``field`` is the ``AuthSettings`` attribute name."""
    if not field:
        return None
    return getattr(settings, _ALIAS_FIELDS.get(field, field), None)


class SettingsStore:
    """Reads merged settings and writes overrides (secrets encrypted)."""

    def __init__(self, session: AsyncSession, base: AuthSettings, nav_id: int = 0) -> None:
        self.session = session
        self.base = base
        #: экземпляр webapp, чьи настройки читаем/пишем (0 — корневой)
        self.nav_id = int(nav_id)
        self._fernet = Fernet(
            base64.urlsafe_b64encode(hashlib.sha256(base.secret_key.encode("utf-8")).digest())
        )
        self._raw: dict[str, SettingOverride] | None = None

    # ---- storage -----------------------------------------------------

    async def _load(self) -> dict[str, SettingOverride]:
        if self._raw is None:
            rows = (
                await self.session.execute(
                    select(SettingOverride).where(SettingOverride.nav_id == self.nav_id)
                )
            ).scalars().all()
            self._raw = {row.key: row for row in rows}
        return self._raw

    def _decrypt(self, row: SettingOverride) -> str | None:
        if row.value is None:
            return None
        if not row.is_secret:
            return row.value
        try:
            return self._fernet.decrypt(row.value.encode("ascii")).decode("utf-8")
        except (InvalidToken, ValueError):
            logger.warning("Setting %s cannot be decrypted (changed SECRET_KEY?)", row.key)
            return None

    @staticmethod
    def _coerce(spec: SettingDef, raw: Any) -> Any:
        if raw is None or raw == "":
            return None
        if spec.type == BOOL:
            return bool(raw) if isinstance(raw, bool) else str(raw).strip().lower() in {"1", "true", "yes", "on"}
        if spec.type == INT:
            try:
                return int(raw)
            except (TypeError, ValueError):
                return None
        value = str(raw).strip()
        if spec.type == CHOICE and spec.choices and value not in spec.choices:
            return spec.default
        return value

    # ---- reading -----------------------------------------------------

    async def get(self, key: str) -> Any:
        spec = _BY_KEY[key]
        row = (await self._load()).get(key)
        if row is not None:
            value = self._coerce(spec, self._decrypt(row))
            if value is not None:
                return value
        env_value = _env_value(self.base, spec.env)
        if env_value not in (None, ""):
            # Keep falsy-but-valid values: "none", 0, False.
            coerced = self._coerce(spec, env_value)
            return spec.default if coerced is None else coerced
        return spec.default

    async def get_many(self, *keys: str) -> dict[str, Any]:
        return {key: await self.get(key) for key in keys}

    async def provider(self, name: str) -> SocialProvider:
        spec = provider_spec(name)
        values = await self.get_many(
            f"social.{name}.client_id",
            f"social.{name}.client_secret",
            f"social.{name}.scope",
            f"social.{name}.allowed_emails",
            f"social.{name}.allowed_domains",
        )
        extra: dict[str, Any] = {"client_id": values[f"social.{name}.client_id"] or "",
                                 "client_secret": values[f"social.{name}.client_secret"] or "",
                                 "scope": values[f"social.{name}.scope"] or spec.scope}
        for field_name in ("authorize_url", "token_url", "userinfo_url", "discovery_url"):
            if spec.oidc_discovery or getattr(spec, field_name):
                extra[field_name] = await self.get(f"social.{name}.{field_name}")
        emails = [e.strip().lower() for e in str(values[f"social.{name}.allowed_emails"] or "").split(",") if e.strip()]
        domains = [
            d.strip().lower().lstrip("@")
            for d in str(values[f"social.{name}.allowed_domains"] or "").split(",")
            if d.strip()
        ]
        return SocialProvider(spec, allowed_emails=emails, allowed_domains=domains, **extra)

    async def enabled_providers(self) -> list[SocialProvider]:
        out: list[SocialProvider] = []
        for name in PROVIDERS:
            if await self.get(f"social.{name}.enabled"):
                provider = await self.provider(name)
                if provider.configured:
                    out.append(provider)
        return out

    async def smtp(self) -> SmtpSettings:
        keys = (
            "smtp.host", "smtp.port", "smtp.user", "smtp.password",
            "smtp.from_email", "smtp.from_name", "smtp.tls",
        )
        v = await self.get_many(*keys)
        return SmtpSettings(
            host=v["smtp.host"] or "",
            port=v["smtp.port"] or 587,
            user=v["smtp.user"] or "",
            password=v["smtp.password"] or "",
            from_email=v["smtp.from_email"] or v["smtp.user"] or "",
            from_name=v["smtp.from_name"] or "neurocad-dev",
            use_tls=bool(v["smtp.tls"]),
        )

    async def public_view(self) -> dict[str, Any]:
        """Every setting with its value; secrets only as ``has_value``."""
        raw = await self._load()
        out: dict[str, Any] = {}
        for spec in SETTING_DEFS:
            stored = raw.get(spec.key)
            if spec.secret:
                secret = self._decrypt(stored) if stored is not None else None
                out[spec.key] = {"value": None, "has_value": bool(secret or _env_value(self.base, spec.env)),
                                 "is_default": stored is None}
            else:
                value = await self.get(spec.key)
                out[spec.key] = {
                    "value": value,
                    "has_value": value not in (None, ""),
                    # True when neither the DB nor .env overrides the built-in default.
                    "is_default": stored is None and _env_value(self.base, spec.env) in (None, ""),
                }
        out["_groups"] = GROUP_TITLES
        return out

    # ---- writing -----------------------------------------------------

    async def set_many(self, values: dict[str, Any]) -> None:
        for key, value in values.items():
            spec = _BY_KEY.get(key)
            if spec is None:
                continue
            if spec.secret and (value is None or value == ""):
                continue  # empty secret input keeps the stored one
            row = (
                await self.session.execute(
                    select(SettingOverride).where(
                        SettingOverride.nav_id == self.nav_id, SettingOverride.key == key
                    )
                )
            ).scalar_one_or_none()
            if row is None:
                row = SettingOverride(nav_id=self.nav_id, key=key, is_secret=spec.secret)
                self.session.add(row)
            if value is None:
                row.value = None
            elif spec.secret:
                row.value = self._fernet.encrypt(str(value).encode("utf-8")).decode("ascii")
            elif spec.type == BOOL:
                row.value = "true" if value else "false"
            elif spec.type == INT:
                row.value = str(int(value))
            else:
                row.value = str(value)
            row.is_secret = spec.secret
        await self.session.commit()
        self._raw = None

    async def reset(self, key: str) -> None:
        if key not in _BY_KEY:
            return
        await self.session.execute(
            delete(SettingOverride).where(
                SettingOverride.nav_id == self.nav_id, SettingOverride.key == key
            )
        )
        await self.session.commit()
        self._raw = None


async def overridden_keys(session: AsyncSession, nav_id: int = 0) -> set[str]:
    rows = (
        await session.execute(select(SettingOverride.key).where(SettingOverride.nav_id == nav_id))
    ).scalars().all()
    return set(rows)
