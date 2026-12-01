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
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.nav.models import NavModule, utcnow
from neurocad_dev.core.discovery import NO_INIT_PREFIX, _import_flat, has_code
from neurocad_dev.back.nav.roles import RoleService

__all__ = ["ModuleCatalog", "folder_names"]

logger = logging.getLogger("neurocad_dev.nav")

_SKIP_PREFIXES = ("_", ".")


def folder_names(root: Path) -> list[str]:
    """Module names inside ``root``, sorted; empty if the root is missing.

    Both shapes count: a package with ``__init__.py``, and a ``_nsp_<name>``
    folder for projects that keep ``__init__.py`` out of their code
    (see :mod:`neurocad_dev.core.discovery`).
    """
    if not root.is_dir():
        return []
    names: list[str] = []
    for entry in sorted(root.iterdir(), key=lambda p: p.name):
        if not entry.is_dir() or entry.name.startswith("."):
            continue
        if entry.name.startswith(NO_INIT_PREFIX):
            name = entry.name[len(NO_INIT_PREFIX) :]
            if has_code(entry, name, root):
                names.append(name)
        elif not entry.name.startswith(_SKIP_PREFIXES):
            is_package = entry.joinpath("__init__.py").is_file()
            if is_package or has_code(entry, entry.name, root):
                names.append(entry.name)
    return names


def _meta(package: str, name: str) -> tuple[str, str]:
    """``(title, version)`` from the module; falls back to the folder name."""
    try:
        root = Path(import_module(package).__path__[0])
        if not (root / name / "__init__.py").is_file() and (
            (root / f"{NO_INIT_PREFIX}{name}").is_dir() or has_code(root / name, name, root)
        ):
            module = _import_flat(package, name)
        else:
            module = import_module(f"{package}.{name}")
    except Exception as exc:  # a broken module must not stop the app
        logger.warning("module %s could not be imported: %s", name, exc)
        return name, ""
    title = getattr(module, "TITLE", None) or getattr(module, "title", None) or name
    version = getattr(module, "VERSION", None) or getattr(module, "version", None) or ""
    return str(title)[:200], str(version)[:32]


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
            title, version = _meta(package, name)
            row = rows.get(name)
            if row is None:
                self.session.add(
                    NavModule(
                        name=name,
                        title=title,
                        version=version,
                        is_present=True,
                        last_synced_at=now,
                    )
                )
            else:
                row.title = title
                row.version = version
                row.is_present = True
                row.last_synced_at = now

        for name, row in rows.items():
            if name not in present and row.is_present:
                row.is_present = False
                row.last_synced_at = now
                logger.info("module %s is no longer present in %s (kept in the catalogue)", name, root)

        await self.session.commit()
        return present

    async def sync_all(self, groups: dict[Path, str]) -> None:
        """Sync several roots at once (the library's own modules + the project's)."""
        for root, package in groups.items():
            await self.sync(root, package)
        await RoleService(self.session).ensure_system_roles()

