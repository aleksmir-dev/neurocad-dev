# neurocad_dev/catalog/__init__.py

"""Модуль «Каталог страниц» (``catalog``).

Карточка-экземпляр модуля — каталог (оглавление). Дерево хранится в одном
JSON-поле в таблице ``nc_catalog_trees`` (ключ — ``nav_id`` карточки):

    {"items": [
        {"title": "Введение", "nav_id": 12},
        {"title": "Руководство", "children": [
            {"title": "Установка", "nav_id": 13}
        ]}
    ]}

Листовые ветки ссылаются на **карточки модуля ``htmlpage``** (``nav_id`` страницы);
контент страниц — забота ``htmlpage``. Ветка без ``nav_id`` — папка каталога.

Меню модуля: один пункт — название каталога (у каждого экземпляра своё) и
под ним дерево страниц этого каталога; при открытом экране каталога левое меню
перехватывается (Навигатор + дерево).

Дерево правит агент (LLM из чата) инструментами ``catalog_*``; ручного
редактора дерева в UI нет.
"""
from __future__ import annotations

from neurocad_dev.catalog.router import MODULE_NAME, TITLE, VERSION, ICON, UI_PATH, MENU_KEY, build_router, tools

__all__ = [
    "ICON",
    "MENU_KEY",
    "MODULE_NAME",
    "TITLE",
    "UI_PATH",
    "VERSION",
    "build_router",
    "tools",
]
