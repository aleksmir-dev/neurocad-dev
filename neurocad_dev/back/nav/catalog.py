# neurocad_dev/back/nav/catalog.py

"""Module catalogue: sync ``nc_modules`` with the folders under ``/core/``.

Every package in the module root becomes a row (``name`` = folder name).
Discovery is the same as for routers (:mod:`neurocad_dev.core.discovery`), so
"what is installed" and "what is exposed" can never disagree.

A folder that disappears does **not** delete its row: nav instances point at
it by name, and their data must survive a temporary deploy. ``is_present``
turns false instead, and creating new instances of it is refused until the
folder comes back.

The catalogue is for superadmins; nothing here is exposed to other users.
"""

from __future__ import annotations

import logging
from importlib import import_module
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.nav.models import NavModule, utcnow
from neurocad_dev.core.discovery import has_code, load_module
from neurocad_dev.back.nav.roles import RoleService

__all__ = ["ModuleCatalog", "folder_names"]

logger = logging.getLogger("neurocad_dev.nav")

_SKIP_PREFIXES = ("_", ".")


def folder_names(root: Path) -> list[str]:
    """Module names inside ``root``, sorted; empty if the root is missing.

    A folder is a module when it holds code to import — ``__init__.py`` is
    optional (same rule as :mod:`neurocad_dev.core.discovery`).
    """
    if not root.is_dir():
        return []
    return [
        entry.name
        for entry in sorted(root.iterdir(), key=lambda p: p.name)
        if entry.is_dir()
        and not entry.name.startswith(_SKIP_PREFIXES)
        and entry.name.isidentifier()
        and has_code(entry, entry.name)
    ]


def _meta(package: str, name: str) -> tuple[str, str]:
    """``(title, version)`` of a module; falls back to the folder name.

    ``TITLE``/``VERSION`` live in the document that defines ``router``
    (``__init__.py``, ``module.py`` or ``<name>.py``) — the ``Module`` wrapper
    carries no such attributes.
    """
    title, version, _description = _meta_full(package, name)
    return title, version


def _meta_full(package: str, name: str) -> tuple[str, str, str]:
    """``(title, version, description)`` модуля из его документа."""
    try:
        module = load_module(package, name)
    except Exception as exc:  # a broken module must not stop the app
        logger.warning("module %s could not be imported: %s", name, exc)
        return name, "", ""
    document = module.document
    title = getattr(document, "TITLE", None) or getattr(document, "title", None) or name
    description = getattr(document, "DESCRIPTION", None) or getattr(document, "description", None) or ""
    # версия: package.json модуля (источник истины) → VERSION в module.py
    from neurocad_dev.core.versioning import module_dir, module_version

    version = module_version(document, module_dir(name, package))
    return str(title)[:200], str(version)[:32], str(description)[:500]


class ModuleCatalog:
    """Keeps ``nc_modules`` in step with the module root."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def sync(self, root: Path, package: str) -> list[str]:
        """Upsert one row per folder; mark vanished ones ``is_present=False``."""
        present = folder_names(root)
        rows = {row.name: row for row in (await self.session.execute(select(NavModule))).scalars().all()}
        now = utcnow()

        for name in present:
            title, version, description = _meta_full(package, name)
            row = rows.get(name)
            if row is None:
                self.session.add(
                    NavModule(
                        name=name,
                        title=title,
                        version=version,
                        description=description or None,
                        is_present=True,
                        last_synced_at=now,
                    )
                )
            else:
                row.title = title
                row.version = version
                if description and not row.description:
                    row.description = description
                row.is_present = True
                row.last_synced_at = now

        # Встроенные модули библиотеки (webapp, blog, catalog) не лежат в
        # app/core проекта — их «пропажу» при синке корня проекта игнорируем,
        # иначе они выпадают из каталога и из выбора модуля для карточек.
        from neurocad_dev.back.nav.service import _MODULE_DOCS

        builtin = set(_MODULE_DOCS.keys())
        for name, row in rows.items():
            if name not in present and name not in builtin and row.is_present:
                row.is_present = False
                row.last_synced_at = now
                logger.info("module %s is no longer present in %s (kept in the catalogue)", name, root)

        try:
            await self.session.commit()
        except IntegrityError:
            # Гонка двух воркеров при первом старте нового модуля: оба увидели
            # его в папке и вставили строку — второй падает на UNIQUE(name).
            # Откатываемся и добираем уже созданную строку первым воркером.
            await self.session.rollback()
            rows2 = {r.name: r for r in (await self.session.execute(select(NavModule))).scalars().all()}
            for name in present:
                row = rows2.get(name)
                if row is None:
                    continue
                title, version, description = _meta_full(package, name)
                row.title = title
                row.version = version
                if description and not row.description:
                    row.description = description
                row.is_present = True
                row.last_synced_at = now
            await self.session.commit()
        return present

    async def sync_all(self, groups: dict[Path, str]) -> None:
        """Sync several roots at once (the library's own modules + the project's)."""
        for root, package in groups.items():
            await self.sync(root, package)
        await RoleService(self.session).ensure_system_roles()

