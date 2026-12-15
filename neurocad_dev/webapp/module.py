# neurocad_dev/webapp/module.py

"""Описание модуля ``webapp`` и его меню.

Меню — декларация пунктов у модуля; оно одинаково для всех его экземпляров.
У ``webapp`` это системные разделы: Навигатор, Пользователи, Роли,
Настройки, Профиль. Каждый путь — от экземпляра: ``/core/webapp/<navId>/...``.
"""

from __future__ import annotations

from fastapi import APIRouter

MODULE_NAME = "webapp"
TITLE = "WebApp"
VERSION = "0.1.0"
DESCRIPTION = "Приложение целиком: навигатор, пользователи, роли, настройки, вход"
ICON = "layers"
UI_PATH = "/core/webapp"

#: Корневой экземпляр webapp платформы (карточки нет — это корень дерева).
ROOT_NAV_ID = 0

#: Меню модуля: одинаково для всех экземпляров; ``:navId`` подставляется
#: активным экземпляром. ``admin`` — пункт только для администратора экземпляра.
MENU: list[dict[str, object]] = [
    {"key": "navigator", "title": "Навигатор", "path": "/", "icon": "grid", "end": True},
    {"key": "users", "title": "Пользователи", "path": "/core/webapp/:navId/users", "icon": "users", "admin": True},
    {"key": "roles", "title": "Роли", "path": "/core/webapp/:navId/roles", "icon": "key", "admin": True},
    {"key": "settings", "title": "Настройки", "path": "/core/webapp/:navId/settings", "icon": "sliders", "admin": True},
    {"key": "profile", "title": "Профиль", "path": "/core/webapp/:navId/profile", "icon": "user"},
]


def build_router() -> APIRouter:
    """Роутер модуля ``webapp``: справочная информация об экземплярах.

    Данные экземпляра (пользователи/роли/настройки) обслуживают
    соответствующие разделы ядра, привязанные к ``nav_id``.
    """
    router = APIRouter(prefix="/webapp", tags=["webapp"])

    @router.get("/meta")
    async def meta() -> dict[str, object]:
        return {
            "module": MODULE_NAME,
            "title": TITLE,
            "version": VERSION,
            "description": DESCRIPTION,
            "root_nav_id": ROOT_NAV_ID,
            "menu": MENU,
        }

    return router
