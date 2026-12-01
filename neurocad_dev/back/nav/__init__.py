# neurocad_dev/back/nav/__init__.py

"""Navigation: module catalogue, nav tree (cards = module instances), roles."""

from __future__ import annotations

from neurocad_dev.back.nav.catalog import ModuleCatalog, folder_names
from neurocad_dev.back.nav.models import NavModule, NavNode, Role, RoleModule
from neurocad_dev.back.nav.roles import Access, RoleService
from neurocad_dev.back.nav.service import SPACE_PERSONAL, SPACE_SHARED, NavService, Viewer

__all__ = [
    "Access",
    "ModuleCatalog",
    "NavModule",
    "NavNode",
    "NavService",
    "Role",
    "RoleModule",
    "RoleService",
    "SPACE_PERSONAL",
    "SPACE_SHARED",
    "Viewer",
    "folder_names",
]
