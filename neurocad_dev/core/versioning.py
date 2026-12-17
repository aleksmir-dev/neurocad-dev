# neurocad_dev/core/versioning.py

"""Версионность модулей без pip.

Единый источник версии модуля — ``package.json`` в его папке (тот же файл,
что читает npm/vite, если у модуля есть свой фронт)::

    app/core/mail/package.json
    {
      "name": "@neurocad-dev/module-mail",
      "version": "0.1.0",
      "private": true
    }

Порядок поиска версии:

1. ``package.json`` → ``version`` (рекомендуемый и единственный источник);
2. ``VERSION`` / ``version`` в документе модуля (``module.py``) — запасной
   вариант для модулей без фронта / ещё не переведённых;
3. пусто.

Обновление версии — правка ``version`` в ``package.json`` + git-тег
``v<version>`` в репозитории модуля (``git tag v0.1.0``). Публикация в npm/PyPI
не нужна.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

__all__ = ["module_version", "read_package_version", "module_dir"]


def module_dir(name: str, package: str = "app.core") -> Path | None:
    """Папка модуля ``app/core/<name>`` (или None, если пакет недоступен)."""
    try:
        from importlib import import_module

        root = import_module(package).__path__[0]
    except Exception:  # noqa: BLE001
        return None
    folder = Path(root) / name
    return folder if folder.is_dir() else None


def read_package_version(folder: Path) -> str:
    """``version`` из ``package.json`` в папке модуля (или пусто)."""
    pkg = folder / "package.json"
    if not pkg.is_file():
        return ""
    try:
        data = json.loads(pkg.read_text(encoding="utf-8"))
    except (ValueError, OSError):
        return ""
    if isinstance(data, dict):
        return str(data.get("version") or "").strip()
    return ""


def module_version(document: Any, folder: Path | None) -> str:
    """Версия модуля: package.json → VERSION в module.py → пусто."""
    if folder is not None:
        version = read_package_version(folder)
        if version:
            return version
    if document is not None:
        value = getattr(document, "VERSION", None) or getattr(document, "version", None) or ""
        return str(value).strip()
    return ""
