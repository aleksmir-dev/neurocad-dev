# neurocad_dev/webapp/__init__.py

"""Модуль «WebApp»: неделимый раздел программы — «сайт» со своей экосистемой.

Экземпляр ``webapp`` (карточка ``nc_nav.module = "webapp"``) — это:
  • свой навигатор (карточки-разделы внутри него);
  • свои пользователи, роли, настройки, авторизация;
  • свой домен (2-го уровня или бесплатный 3-го ``<username>.<домен>``).

Корневой экземпляр платформы — ``ROOT_NAV_ID = 0`` (карточки нет — это корень
дерева), но у него те же свойства ``webapp``: его данные лежат в таблицах
``nav_id = 0`` (``nc_users.nav_id = 0`` и т.д.).

Модуль неудаляемый: ядро системы — это экземпляр ``webapp``.
"""
from __future__ import annotations

from neurocad_dev.webapp.module import (
    ICON,
    MENU,
    MODULE_NAME,
    TITLE,
    VERSION,
    ROOT_NAV_ID,
    build_router,
)

__all__ = [
    "ICON",
    "MENU",
    "MODULE_NAME",
    "ROOT_NAV_ID",
    "TITLE",
    "VERSION",
    "build_router",
]
