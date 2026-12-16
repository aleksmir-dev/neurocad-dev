# neurocad_dev/htmltemplate/__init__.py

"""Модуль «Шаблон HTML»: базовый каркас страниц (слот ``content`` + CSS).

Страницы модуля «HTML-страница» можно собрать на этом каркасе: содержимое
подставляется в слот ``<main data-slot="content"></main>``, CSS шаблона
добавляется в ``<head>``. Данные — ``nc_htmltemplate_templates`` с колонкой
``nav_id`` (экземпляр — строка).
"""
from __future__ import annotations

from neurocad_dev.htmltemplate.router import build_router, tools as html_template_tools

__all__ = ["build_router", "html_template_tools"]
