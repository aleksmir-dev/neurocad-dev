# neurocad_dev/core/contracts.py
#
# Реестр контрактов ядра — точки, которые модуль может ЗАМЕНИТЬ своей
# реализацией (а не только дополнить хуком).
#
# Ядро регистрирует реализации по умолчанию; модуль в своём ``module.py``
# (или любом файле, импортируемом при загрузке модуля) вызывает
# ``contracts.register(name, factory, owner="<module>")`` — и ядро начинает
# брать реализацию из реестра.
#
# Контракт — это фабрика: ``factory(*args, **kwargs) -> объект``. Сигнатуры
# вызовов фиксированы (см. ``DEFAULTS``): например ``auth_service(manager,
# session, nav_id) -> AuthService``. Реализация может быть наследником
# штатного класса (переопределив пару методов) или полностью своей.
#
# Штатные контракты:
#
#   auth_service    (manager, session, nav_id=0)   — AuthService: вход, сессии,
#                                                      регистрация, подтверждение, пароль
#   admin_service   (manager, session, nav_id=0)   — AdminService: пользователи (админка)
#   role_service    (manager, session, nav_id=0)   — RoleService: роли и права
#   nav_service     (manager, session)             — NavService: навигатор
#   mailer          (manager)                      — Mailer: отправка писем
#   captcha         (manager)                      — CaptchaService: капча
#   llm             (manager, session)             — резолвер LLM (resolve_llm)
#
# Замена роутов (``/auth/*``, ``/admin/*``, ...) — см. ``REPLACES`` в module.py
# и ``app.py``: модуль объявляет ``REPLACES = ["routes:auth"]`` и приносит свой
# роутер (без префикса-конфликта — core-роутер с тем же именем не включается).
#
# Диагностика: ``contracts.describe()`` — что кем заменено; в лог при старте
# пишется INFO о каждой замене, при двойной замене одного имени — ошибка.

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any, Callable

__all__ = [
    "Contract",
    "register",
    "resolve",
    "factory",
    "has",
    "describe",
    "replaced",
    "reset",
    "BUILTIN_CONTRACTS",
]

logger = logging.getLogger("neurocad_dev.contracts")


@dataclass(slots=True)
class Contract:
    name: str
    fn: Callable[..., Any]
    owner: str = "library"
    title: str = ""
    default: Callable[..., Any] | None = None  # factory ядра (для reset/сравнения)

    def is_replaced(self) -> bool:
        return self.owner != "library" and self.fn is not self.default


_REGISTRY: dict[str, Contract] = {}


def register(name: str, fn: Callable[..., Any], *, owner: str = "library", title: str = "") -> Contract:
    """Зарегистрировать реализацию контракта (заменяет прежнюю).

    ``owner`` — имя модуля (для лога/диагностики): ``"library"`` — реализация
    по умолчанию. Два разных модуля не могут заменить одно и то же имя — это
    ошибка на старте, а не тихая перезапись.
    """
    name = (name or "").strip()
    if not name:
        raise ValueError("contract name is empty")
    current = _REGISTRY.get(name)
    if current is not None and current.owner != "library" and owner != "library" and current.owner != owner:
        raise RuntimeError(
            f"контракт '{name}' уже заменён модулем '{current.owner}'; "
            f"модуль '{owner}' не может заменить его ещё раз"
        )
    contract = Contract(
        name=name,
        fn=fn,
        owner=owner,
        title=title or (current.title if current else ""),
        default=(current.default if current is not None else (fn if owner == "library" else None)),
    )
    if owner != "library":
        logger.info("contract '%s' replaced by module '%s'", name, owner)
    _REGISTRY[name] = contract
    return contract


def factory(name: str) -> Callable[..., Any]:
    contract = _REGISTRY.get(name)
    if contract is None:
        raise KeyError(f"contract '{name}' is not registered")
    return contract.fn


def resolve(name: str, *args: Any, **kwargs: Any) -> Any:
    """Созвать реализацию контракта (фабрику) с аргументами."""
    return factory(name)(*args, **kwargs)


def has(name: str) -> bool:
    return name in _REGISTRY


def replaced() -> dict[str, str]:
    """``{contract: module}`` — контракты, заменённые модулями."""
    return {c.name: c.owner for c in _REGISTRY.values() if c.is_replaced()}


def describe() -> list[dict[str, Any]]:
    return [
        {"name": c.name, "title": c.title, "owner": c.owner, "replaced": c.is_replaced()}
        for c in sorted(_REGISTRY.values(), key=lambda item: item.name)
    ]


def reset() -> None:
    """Вернуть реализации по умолчанию (для тестов)."""
    for contract in _REGISTRY.values():
        if contract.default is not None:
            contract.fn = contract.default
            contract.owner = "library"


#: Какие контракты обязано зарегистрировать ядро (и что они делают).
BUILTIN_CONTRACTS: dict[str, str] = {
    "auth_service": "AuthService: вход, сессии, регистрация, подтверждение e-mail, пароль",
    "admin_service": "AdminService: пользователи в админке",
    "role_service": "RoleService: роли и права",
    "nav_service": "NavService: навигатор",
    "mailer": "Mailer: отправка писем",
    "captcha": "CaptchaService: капча",
    "llm": "резолвер LLM (resolve_llm)",
}
