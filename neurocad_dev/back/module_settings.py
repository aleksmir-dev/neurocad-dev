# neurocad_dev/back/module_settings.py

"""Настройки модулей: у каждого модуля свой блок настроек.

Модуль объявляет их в ``module.py`` списком ``SETTINGS`` — в том же формате,
что используется админкой библиотеки (key / label / type / default / secret /
choices / hint / group)::

    # app/core/mail/module.py
    SETTINGS = [
        {"key": "host", "label": "IMAP-сервер", "type": "str", "default": ""},
        {"key": "port", "label": "Порт", "type": "int", "default": 993},
        {"key": "password", "label": "Пароль", "type": "str", "secret": True},
    ]

Библиотека сама даёт модулю единый API (без ручных роутов):

    GET    /api/<module>/settings           — значения (секреты: has_value)
    PATCH  /api/<module>/settings           — сохранить {"values": {key: value}}
    DELETE /api/<module>/settings/<key>     — сбросить к значению по умолчанию

Значения хранятся в общей таблице ``nc_settings`` с префиксом ``module.<module>.``
(секреты — зашифрованы тем же ключом, что и глобальные настройки). Поэтому
настройки модуля не распухают глобальную админку и переносимы в любой проект.
"""

from __future__ import annotations

import base64
import hashlib
from typing import Any

from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, Request
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import SettingOverride, User
from neurocad_dev.back.nav.service import module_settings_definitions
from neurocad_dev.back.settings import AuthSettings

__all__ = [
    "build_module_settings_router",
    "get_module_settings",
    "module_setting_value",
    "setting_key",
    "module_settings_prefix",
    "normalise_definitions",
]

_BOOL = "bool"
_INT = "int"
#: человекочитаемые названия групп настроек модулей (иначе — ключ группы)
_GROUP_TITLES = {
    "general": "Основные",
    "imap": "Почта (IMAP)",
    "imap2": "Второй ящик (IMAP)",
    "nalog": "Мой налог",
}
_TYPES = ("bool", "str", "text", "int", "choice")

#: префикс ключей модулей в nc_settings (отличает от глобальных настроек)
_PREFIX = "module."


def setting_key(module: str, key: str) -> str:
    """Полный ключ в nc_settings: ``module.<module>.<key>``."""
    return f"{_PREFIX}{module}.{key}"


def module_settings_prefix(module: str) -> str:
    return f"{_PREFIX}{module}."


def _fernet(secret_key: str) -> Fernet:
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(secret_key.encode("utf-8")).digest()))


def normalise_definitions(raw: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """Привести объявления SETTINGS к единому виду (group по умолчанию)."""
    out: list[dict[str, Any]] = []
    for item in raw or []:
        if not isinstance(item, dict):
            continue
        key = str(item.get("key") or "").strip()
        if not key:
            continue
        kind = str(item.get("type") or "str").strip().lower()
        if kind not in _TYPES:
            kind = "str"
        choices = item.get("choices") or ()
        out.append(
            {
                "key": key,
                "group": str(item.get("group") or "general"),
                # человекочитаемое название группы (необязательно): модуль может
                # задать его в любом объявлении SETTINGS — страница настроек
                # модуля покажет его вместо ключа группы
                "group_title": str(item.get("group_title") or ""),
                "label": str(item.get("label") or key),
                "type": kind,
                "default": item.get("default"),
                "choices": list(choices),
                "secret": bool(item.get("secret", False)),
                "hint": str(item.get("hint") or ""),
            }
        )
    return out


async def _rows(session: AsyncSession, module: str) -> dict[str, SettingOverride]:
    prefix = module_settings_prefix(module)
    rows = (
        await session.execute(
            select(SettingOverride).where(SettingOverride.key.like(prefix + "%"))
        )
    ).scalars().all()
    return {row.key[len(prefix):]: row for row in rows}


def _decrypt(fernet: Fernet, row: SettingOverride) -> str | None:
    if row.value is None:
        return None
    if not row.is_secret:
        return row.value
    try:
        return fernet.decrypt(row.value.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError):
        return None


def _coerce(kind: str, raw: Any) -> Any:
    if raw is None or raw == "":
        return None
    if kind == _BOOL:
        return bool(raw) if isinstance(raw, bool) else str(raw).strip().lower() in {"1", "true", "yes", "on"}
    if kind == _INT:
        try:
            return int(raw)
        except (TypeError, ValueError):
            return None
    return str(raw).strip()


def _view(defs: list[dict[str, Any]], stored: dict[str, SettingOverride], fernet: Fernet) -> dict[str, Any]:
    values: dict[str, Any] = {}
    definitions: list[dict[str, Any]] = []
    for d in defs:
        row = stored.get(d["key"])
        if d["secret"]:
            secret = _decrypt(fernet, row) if row is not None else None
            values[d["key"]] = {"value": None, "has_value": bool(secret), "is_default": row is None}
        else:
            value = _coerce(d["type"], _decrypt(fernet, row)) if row is not None else None
            if value is None:
                value = d["default"]
            values[d["key"]] = {
                "value": value,
                "has_value": value not in (None, ""),
                "is_default": row is None,
            }
        definitions.append(
            {
                "key": d["key"],
                "group": d["group"],
                "label": d["label"],
                "type": d["type"],
                "choices": d["choices"],
                "secret": d["secret"],
                "hint": d["hint"],
                "overridden": row is not None,
                "default": None if d["secret"] else d["default"],
            }
        )
    # Ключи как в общем API настроек: setting_values / setting_definitions
    # (UI-маппер snake→camel не должен ломать ключи с точками) + названия групп.
    groups: dict[str, str] = {}
    for d in defs:
        g = d["group"]
        if g not in groups:
            title = d.get("group_title") or ""
            groups[g] = title or _GROUP_TITLES.get(g, g if g != "general" else "Основные")
    return {"setting_values": values, "setting_definitions": definitions, "groups": groups}


def build_module_settings_router(manager: Any, module: str) -> APIRouter | None:
    """Роутер единого API настроек модуля (или None, если SETTINGS не объявлены)."""
    defs = normalise_definitions(module_settings_definitions(module))
    if not defs:
        return None

    settings: AuthSettings = manager.settings
    by_key = {d["key"]: d for d in defs}
    router = APIRouter(tags=["module-settings"])

    async def get_settings(
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
        _admin: User = Depends(manager.current_admin()),  # noqa: B008
    ) -> dict[str, Any]:
        return _view(defs, await _rows(session, module), _fernet(settings.secret_key))

    async def save_settings(
        request: Request,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
        _admin: User = Depends(manager.current_admin()),  # noqa: B008
    ) -> dict[str, Any]:
        try:
            body = await request.json()
        except Exception:  # noqa: BLE001
            body = {}
        values = body.get("values") if isinstance(body, dict) else None
        if not isinstance(values, dict):
            values = body if isinstance(body, dict) else {}

        fernet = _fernet(settings.secret_key)
        existing = await _rows(session, module)
        for key, raw_value in values.items():
            spec = by_key.get(key)
            if spec is None:
                continue
            if spec["secret"] and (raw_value is None or raw_value == ""):
                continue  # пустое поле — оставить сохранённый секрет
            full = setting_key(module, key)
            row = existing.get(key)
            if row is None:
                row = SettingOverride(key=full, is_secret=spec["secret"])
                session.add(row)
            if raw_value is None:
                row.value = None
            elif spec["secret"]:
                row.value = fernet.encrypt(str(raw_value).encode("utf-8")).decode("ascii")
            elif spec["type"] == _BOOL:
                row.value = "true" if raw_value else "false"
            elif spec["type"] == _INT:
                row.value = str(int(raw_value))
            else:
                row.value = str(raw_value)
            row.is_secret = spec["secret"]
        await session.commit()
        return _view(defs, await _rows(session, module), fernet)

    async def reset_setting(
        key: str,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
        _admin: User = Depends(manager.current_admin()),  # noqa: B008
    ) -> dict[str, Any]:
        if key in by_key:
            await session.execute(
                delete(SettingOverride).where(SettingOverride.key == setting_key(module, key))
            )
            await session.commit()
        return _view(defs, await _rows(session, module), _fernet(settings.secret_key))

    router.add_api_route(f"/api/{module}/settings", get_settings, methods=["GET"])
    router.add_api_route(f"/api/{module}/settings", save_settings, methods=["PATCH"])
    router.add_api_route(f"/api/{module}/settings/{{key}}", reset_setting, methods=["DELETE"])
    return router


async def get_module_settings(
    session: AsyncSession, module: str, secret_key: str
) -> dict[str, Any]:
    """Значения настроек модуля для его собственного кода (plain dict).

    Возвращает ``{key: value}`` по ``SETTINGS`` модуля: обычные — как есть,
    секреты — расшифрованными; незаданные — значением по умолчанию.
    """
    from neurocad_dev.back.nav.service import module_settings_definitions

    defs = normalise_definitions(module_settings_definitions(module))
    stored = await _rows(session, module)
    fernet = _fernet(secret_key)
    out: dict[str, Any] = {}
    for d in defs:
        row = stored.get(d["key"])
        if row is not None:
            value = _coerce(d["type"], _decrypt(fernet, row))
            if value is not None:
                out[d["key"]] = value
                continue
        out[d["key"]] = d["default"]
    return out


async def module_setting_value(
    session: AsyncSession, module: str, key: str, default: Any, secret_key: str
) -> Any:
    """Одно значение настройки модуля (или default)."""
    values = await get_module_settings(session, module, secret_key)
    return values.get(key, default)
