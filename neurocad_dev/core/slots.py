# neurocad_dev/core/slots.py
#
# Реестр «точек расширения» (slots): модуль-ХОСТ объявляет точку (место в
# своём экране), а любой другой модуль-ГОСТЬ вписывает в неё свой пункт
# (вкладку/блок) — НЕ импортируя хост и не правя его код.
#
# Зачем: модули neurocad-dev живут в отдельных репозиториях и должны
# оставаться независимыми. Прямой импорт «профиль → биллинг» сломал бы
# сборку, если биллинг не установлен. Слот — это строка-ключ (контракт),
# связь «по имени», а не по коду.
#
# Использование (в module.py модуля):
#
#   # модуль-хост (напр. «Профиль пользователя») — объявляет точку:
#   SLOTS = [
#       {"key": "profile.tabs", "title": "Вкладки профиля"},
#   ]
#
#   # модуль-гость (напр. billing) — добавляет пункт в чужую точку:
#   EXTENDS = [
#       {"slot": "profile.tabs", "key": "billing", "title": "Баланс и тариф",
#        "icon": "wallet", "order": 20, "screen": "billing"},
#   ]
#
# Поля пункта (item):
#   slot     — ключ точки (обязателен)
#   key      — ключ пункта внутри точки (обязателен, уникален в точке)
#   title    — подпись вкладки/блока
#   icon     — имя иконки (как в menu модулей)
#   order    — сортировка (меньше — раньше; по умолчанию 100)
#   screen   — ключ экрана/компонента модуля-гостя (что рендерить)
#   admin    — показывать только администратору
#   auth     — требуется вход (по умолчанию True)
#   module   — проставляется автоматически (кто добавил)
#
# Регистрация идёт при загрузке модулей (discovery): SLOTS и EXTENDS из
# ``module.py`` собираются в тот же реестр. Диагностика: ``slots.describe()``
# — что объявлено, что вписано, неизвестные слоты (пункт в чужую точку,
# которой нет — предупреждение в лог, не ошибка).

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any

__all__ = [
    "Slot",
    "bind",
    "extensions_for",
    "bindings",
    "reset_bindings",
    "Extension",
    "declare",
    "extend",
    "extensions",
    "slots",
    "describe",
    "reset",
    "collect_from_document",
]

logger = logging.getLogger("neurocad_dev.slots")


@dataclass(slots=True)
class Slot:
    key: str
    title: str = ""
    owner: str = ""  # модуль, объявивший точку


@dataclass(slots=True)
class Extension:
    slot: str
    key: str
    title: str = ""
    icon: str = ""
    order: int = 100
    screen: str = ""
    admin: bool = False
    auth: bool = True
    module: str = ""  # кто добавил
    extra: dict[str, Any] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "slot": self.slot,
            "key": self.key,
            "title": self.title,
            "icon": self.icon,
            "order": self.order,
            "screen": self.screen,
            "admin": self.admin,
            "auth": self.auth,
            "module": self.module,
        }
        if self.extra:
            out.update(self.extra)
        return out


_SLOTS: dict[str, Slot] = {}
_EXT: dict[str, list[Extension]] = {}
_EXT_KEYS: dict[str, dict[str, Extension]] = {}
#: Привязки экземпляров: (slot, host_nav_id) -> [Extension] (модуль-гость
#: указал в своей карточке config {"slot": "...", "host_nav_id": N}).
_BIND: dict[tuple[str, int], list[Extension]] = {}

#: Точки расширения, которые объявляет ядро (экран «Обзор» — не модуль, но
#: принимает виджеты, которые регистрируют модули через EXTENDS).
CORE_SLOTS: tuple[tuple[str, str], ...] = (
    ("overview.widgets", "Виджеты обзора"),
)


def _declare_core_slots() -> None:
    for key, title in CORE_SLOTS:
        if key not in _SLOTS:
            _SLOTS[key] = Slot(key=key, title=title, owner="")


_declare_core_slots()


def declare(key: str, *, title: str = "", owner: str = "") -> Slot:
    """Объявить точку расширения (модуль-хост)."""
    key = (key or "").strip()
    if not key:
        raise ValueError("slot key is empty")
    cur = _SLOTS.get(key)
    if cur is not None and owner and cur.owner and cur.owner != owner:
        raise RuntimeError(f"слот '{key}' уже объявлен модулем '{cur.owner}'")
    slot = Slot(key=key, title=title or (cur.title if cur else ""), owner=owner or (cur.owner if cur else ""))
    _SLOTS[key] = slot
    return slot


def extend(item: dict[str, Any], *, owner: str = "") -> Extension:
    """Добавить пункт в точку расширения (модуль-гость)."""
    slot = str(item.get("slot") or "").strip()
    key = str(item.get("key") or "").strip()
    if not slot or not key:
        raise ValueError("slot item requires 'slot' and 'key'")
    order = item.get("order", 100)
    try:
        order = int(order)
    except (TypeError, ValueError):
        order = 100
    ext = Extension(
        slot=slot,
        key=key,
        title=str(item.get("title") or ""),
        icon=str(item.get("icon") or ""),
        order=order,
        screen=str(item.get("screen") or ""),
        admin=bool(item.get("admin")),
        auth=bool(item.get("auth", True)),
        module=str(owner or item.get("module") or ""),
    )
    # лишние поля (произвольные) — сохраняем: пригодятся (напр. «nav_id»)
    known = {"slot", "key", "title", "icon", "order", "screen", "admin", "auth", "module"}
    for k, v in item.items():
        if k not in known:
            ext.extra[str(k)] = v
    bucket = _EXT.setdefault(slot, [])
    keys = _EXT_KEYS.setdefault(slot, {})
    if key in keys:
        prev = keys[key]
        if prev.module and owner and prev.module != owner:
            raise RuntimeError(
                f"пункт '{key}' слота '{slot}' уже добавлен модулем '{prev.module}'"
            )
        bucket.remove(prev)
    bucket.append(ext)
    keys[key] = ext
    if slot not in _SLOTS:
        logger.warning("слот '%s' добавлен модулем '%s', но никем не объявлен", slot, ext.module or "?")
    return ext


def slots() -> list[Slot]:
    """Все объявленные точки расширения."""
    return sorted(_SLOTS.values(), key=lambda s: s.key)


def extensions(slot: str | None = None) -> list[Extension]:
    """Пункты слота (или всех слотов), отсортированные по order/key."""
    if slot is not None:
        items = list(_EXT.get(slot, []))
    else:
        items = [e for bucket in _EXT.values() for e in bucket]
    return sorted(items, key=lambda e: (e.order, e.key))


def bind(slot: str, host_nav_id: int, item: dict[str, Any], *, module: str = "") -> Extension:
    """Привязать пункт-экземпляр (карьер-хост ``host_nav_id``) к слоту.

    item — как в extend (key, title, icon, order, screen, module), плюс
    ``host_nav_id``. Экземпляр-гость в своём config указывает::
        {"slot": "profile.tabs", "host_nav_id": 45}
    """
    slot = (slot or "").strip()
    host = int(host_nav_id or 0)
    if not slot or host <= 0:
        raise ValueError("bind: slot and host_nav_id required")
    key = str(item.get("key") or item.get("module") or "item").strip()
    ext = Extension(
        slot=slot, key=key, title=str(item.get("title") or ""),
        icon=str(item.get("icon") or ""), order=int(item.get("order", 100) or 100),
        screen=str(item.get("screen") or ""), admin=bool(item.get("admin")),
        auth=bool(item.get("auth", True)), module=str(module or item.get("module") or ""),
    )
    known = {"slot", "key", "title", "icon", "order", "screen", "admin", "auth", "module", "host_nav_id"}
    for k, v in item.items():
        if k not in known:
            ext.extra[str(k)] = v
    ext.extra["host_nav_id"] = host
    bucket = _BIND.setdefault((slot, host), [])
    bucket = [e for e in bucket if e.key != key]
    bucket.append(ext)
    _BIND[(slot, host)] = bucket
    return ext


def extensions_for(slot: str, host_nav_id: int) -> list[Extension]:
    """Пункты слота для КОНКРЕТНОГО экземпляра-хоста (nav_id)."""
    return sorted(_BIND.get((slot, int(host_nav_id)), []), key=lambda e: (e.order, e.key))


def bindings() -> list[dict[str, Any]]:
    """Все привязки экземпляров (для диагностики)."""
    out: list[dict[str, Any]] = []
    for (slot, host), items in _BIND.items():
        for e in items:
            out.append({"slot": slot, "host_nav_id": host, **e.as_dict()})
    return out


def reset_bindings() -> None:
    """Сбросить привязки экземпляров (для тестов)."""
    _BIND.clear()


def describe() -> dict[str, Any]:
    """Диагностика: точки, пункты, «сироты» (пункт в несуществующий слот)."""
    out: dict[str, Any] = {"slots": [], "orphans": []}
    for s in slots():
        out["slots"].append(
            {
                "key": s.key,
                "title": s.title,
                "owner": s.owner,
                "items": [e.as_dict() for e in extensions(s.key)],
            }
        )
    declared = set(_SLOTS)
    for slot, items in _EXT.items():
        if slot not in declared:
            out["orphans"].append({"slot": slot, "items": [e.as_dict() for e in items]})
    return out


def reset() -> None:
    """Сбросить реестр (для тестов)."""
    _SLOTS.clear()
    _EXT.clear()
    _EXT_KEYS.clear()


def collect_from_document(document: Any, module_name: str) -> None:
    """Собрать SLOTS и EXTENDS из module.py когда модуль загружен (discovery)."""
    for raw in getattr(document, "SLOTS", None) or []:
        if isinstance(raw, str):
            declare(raw, owner=module_name)
        elif isinstance(raw, dict) and raw.get("key"):
            declare(str(raw["key"]), title=str(raw.get("title") or ""), owner=module_name)
    for raw in getattr(document, "EXTENDS", None) or []:
        if isinstance(raw, dict) and raw.get("slot") and raw.get("key"):
            try:
                extend(dict(raw), owner=module_name)
            except Exception as exc:  # noqa: BLE001
                logger.warning("slots: %s — пункт не добавлен: %s", module_name, exc)
