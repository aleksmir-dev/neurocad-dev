# neurocad_dev/blog/__init__.py

"""Модуль «Блог»: страницы статей, которые создаёт и правит LLM из чата.

Редактора у модуля нет по замыслу: содержимое страницы (HTML/CSS/JS в одном
документе) хранится в таблицах элемента-карточки (``nc_blog_pages``) и
меняется **инструментами LLM** — модель вызывает их из чата:

* ``html_page_get``     — прочитать текущую страницу карточки;
* ``html_page_set``     — записать (создать/заменить) HTML-страницу;
* ``html_page_append``  — дописать фрагмент в конец страницы.

Экран модуля только показывает страницу (``/core/blog/<navId>``), без
формы редактирования.

Пакет подключается в ``create_app`` (как ``/auth`` и ``/profile``): роутер
``/blog/*`` и строка модуля в ``nc_modules``.
"""
from __future__ import annotations

from neurocad_dev.blog.router import build_router, tools as html_tools

__all__ = ["build_router", "html_tools"]
