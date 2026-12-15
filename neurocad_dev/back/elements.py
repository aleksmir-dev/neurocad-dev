# neurocad_dev/back/elements.py

"""Таблицы элемента модуля: префикс = ID элемента (п.15 ТЗ).

Правило архитектуры (ТЗ, п.15): у веб-приложений общий движок и одна
PostgreSQL-база, а **таблицы данных модуля получают префикс = ID элемента**.
«Элемент модуля» — экземпляр модуля, т.е. карточка навигатора (``NavNode``):
модуль — класс, элемент — объект.

Имя таблицы элемента: ``nc_e<nav_id>_<name>`` (например,
``nc_e12_buckets`` — бакеты экземпляра карточки №12). Поэтому:

* данные разных экземпляров одного модуля физически не смешиваются;
* удаление карточки = удаление её ``nc_e<id>_*`` таблиц (``drop_element``);
* переименование модуля/элемента не трогает данные.

Модуль объявляет свои таблицы описанием :class:`ElementTable` (имя,
DDL-колонки) и вызывает :func:`ensure_tables` при первом обращении с
конкретным ``nav_id``. Такой же хелпер даёт и SQL-доступ к таблице элемента
(``table_name``, ``quote``) — от ``sqlite`` до ``PostgreSQL``.

Пример (модуль ``backups``)::

    from neurocad_dev.back.elements import ElementTable, ensure_tables, select_rows

    TABLES = [
        ElementTable("stores", "id TEXT PRIMARY KEY, title TEXT, ..."),
        ElementTable("buckets", "id TEXT PRIMARY KEY, ..."),
    ]
    await ensure_tables(session, nav_id, TABLES)
    rows = await select_rows(session, nav_id, "buckets")
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

__all__ = [
    "ElementTable",
    "element_table_name",
    "validate_element_id",
    "ensure_tables",
    "drop_element",
    "list_element_tables",
    "select_rows",
    "execute_element",
    "element_prefix",
]

#: имя таблицы элемента: ``nc_e<id>_<name>``
_PATTERN = re.compile(r"^[a-z][a-z0-9_]{0,48}$")
#: максимальная длина имени таблицы в PostgreSQL (63)
_MAX_TABLE_NAME = 63


@dataclass(frozen=True)
class ElementTable:
    """Описание таблицы модуля, которая живёт под префиксом элемента.

    ``name`` — короткое имя (``buckets``); ``columns`` — определение колонок
    на языке SQL (общий для SQLite/PostgreSQL): ``id TEXT PRIMARY KEY,
    title TEXT``. Полное имя собирается как ``nc_e<nav_id>_<name>``.
    """

    name: str
    columns: str


def validate_element_id(nav_id: Any) -> int:
    """ID элемента — положительное целое (карточка навигатора)."""
    try:
        value = int(nav_id)
    except (TypeError, ValueError):
        raise ValueError(f"Некорректный ID элемента: {nav_id!r}") from None
    if value <= 0:
        raise ValueError(f"ID элемента должен быть положительным: {nav_id!r}")
    return value


def element_prefix(nav_id: Any) -> str:
    """Префикс таблиц элемента: ``nc_e12_``."""
    return f"nc_e{validate_element_id(nav_id)}_"


def element_table_name(nav_id: Any, name: str) -> str:
    """Полное имя таблицы элемента: ``nc_e12_`` + ``buckets``."""
    clean = (name or "").strip().lower()
    if not _PATTERN.match(clean):
        raise ValueError(f"Некорректное имя таблицы элемента: {name!r}")
    full = f"{element_prefix(nav_id)}{clean}"
    if len(full) > _MAX_TABLE_NAME:
        raise ValueError(f"Имя таблицы длиннее {_MAX_TABLE_NAME} символов: {full}")
    return full


async def ensure_tables(session: AsyncSession, nav_id: Any, tables: list[ElementTable]) -> list[str]:
    """Создать таблицы элемента, если их ещё нет (идемпотентно).

    Возвращает полные имена таблиц. ``CREATE TABLE IF NOT EXISTS`` —
    общий синтаксис SQLite/PostgreSQL/MySQL.
    """
    created: list[str] = []
    for table in tables:
        full = element_table_name(nav_id, table.name)
        await session.execute(
            text(f"CREATE TABLE IF NOT EXISTS {full} ({table.columns})")
        )
        created.append(full)
    await session.commit()
    return created


async def drop_element(session: AsyncSession, nav_id: Any, tables: list[ElementTable]) -> list[str]:
    """Удалить таблицы элемента (например, при удалении карточки)."""
    dropped: list[str] = []
    for table in tables:
        full = element_table_name(nav_id, table.name)
        await session.execute(text(f"DROP TABLE IF EXISTS {full}"))
        dropped.append(full)
    await session.commit()
    return dropped


async def list_element_tables(session: AsyncSession, nav_id: Any) -> list[str]:
    """Какие таблицы элемента сейчас есть в базе (``nc_e<id>_*``)."""
    prefix = element_prefix(nav_id)
    dialect = session.bind.dialect.name if session.bind is not None else "sqlite"
    if dialect == "sqlite":
        rows = (
            await session.execute(
                text("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE :like"),
                {"like": f"{prefix}%"},
            )
        ).scalars().all()
    else:
        rows = (
            await session.execute(
                text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = current_schema() AND table_name LIKE :like"
                ),
                {"like": f"{prefix}%"},
            )
        ).scalars().all()
    return sorted(rows)


async def select_rows(
    session: AsyncSession, nav_id: Any, name: str, *, order_by: str | None = None
) -> list[dict[str, Any]]:
    """Все строки таблицы элемента как словари (``SELECT *``)."""
    full = element_table_name(nav_id, name)
    sql = f"SELECT * FROM {full}"
    if order_by:
        if not _PATTERN.match(order_by.lstrip("-").lower()):
            raise ValueError(f"Некорректный order_by: {order_by!r}")
        sql += f" ORDER BY {order_by}"
    result = await session.execute(text(sql))
    return [dict(row._mapping) for row in result]


async def execute_element(
    session: AsyncSession, nav_id: Any, name: str, sql_tail: str, params: dict[str, Any] | None = None
) -> Any:
    """Выполнить SQL над таблицей элемента: ``sql_tail`` начинается с
    ``INSERT``/``DELETE``/``UPDATE``, имя таблицы подставляется автоматически.

    ``execute_element(session, nav_id, "buckets", "DELETE FROM {t} WHERE id = :id",
    {"id": "x"})`` — ``{t}`` заменяется на ``nc_e<nav_id>_buckets``.
    """
    full = element_table_name(nav_id, name)
    statement = sql_tail.replace("{t}", full)
    result = await session.execute(text(statement), params or {})
    await session.commit()
    return result
