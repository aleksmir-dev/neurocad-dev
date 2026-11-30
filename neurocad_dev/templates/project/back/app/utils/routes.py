"""Explicit registry of application routes: auto-discovery of `app/core/*`.

Conventions (Part 3 of the spec):

* Modules live flat under `app/core/` — one directory per module, unique
  names, no nesting.
* API prefix == module directory name: `core/users` -> `/users`.
* Every module package exports `router` from its `__init__.py`.
* Modules are registered in alphabetical order — deterministic startup.
* Fail fast at import time: a module without `__init__.py`, without
  `router`, or a duplicate name raises. No `try/except`.

`utils/` (this package) never imports from `core/` — only the discovery
loop here touches module packages, and only their public `router`.
"""

from __future__ import annotations

from importlib import import_module
from pathlib import Path

from neurocad_dev import App, Module

from app import core as core_package

__all__ = ["MODULES_PACKAGE", "discover_modules", "setup_routes"]

MODULES_PACKAGE = "app.core"

_SKIP_PREFIXES = ("_", ".")


def discover_modules() -> list[Module]:
    """Import every module package and wrap its `router` into a `Module`."""
    core_dir = Path(core_package.__path__[0])
    modules: list[Module] = []
    seen: set[str] = set()

    for entry in sorted(core_dir.iterdir(), key=lambda p: p.name):
        if not entry.is_dir() or entry.name.startswith(_SKIP_PREFIXES):
            continue
        if entry.name == "__pycache__":
            continue
        name = entry.name
        if not entry.joinpath("__init__.py").is_file():
            raise ImportError(
                f"Module directory '{MODULES_PACKAGE}/{name}' has no __init__.py — "
                "every module must be a package exporting 'router'"
            )
        module_path = f"{MODULES_PACKAGE}.{name}"
        package = import_module(module_path)

        if not hasattr(package, "router"):
            raise AttributeError(
                f"Module '{module_path}' does not export 'router' from __init__.py"
            )
        if name in seen:
            raise ValueError(f"Module '{name}' discovered twice")
        seen.add(name)

        modules.append(Module(name=name, router=package.router))

    return modules


def setup_routes(app: App) -> None:
    """Register every discovered module on the application."""
    for module in discover_modules():
        app.include_module(module)
