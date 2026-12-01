# neurocad_dev/core/discovery.py

"""Module discovery: register every package under a directory.

Conventions (Part 3 of the spec):

* modules live flat — one package per module, unique names, no nesting;
* the API prefix equals the package name (``core/users`` -> ``/users``);
* a module package exports ``router`` from its ``__init__.py``;
* registration order is alphabetical — deterministic startup;
* fail fast: a package without ``__init__.py``, without ``router``, or a
  duplicate name raises. No ``try/except``.

Typical ``app/utils/routes.py`` in a project::

    from neurocad_dev.core.discovery import discover_modules

    def setup_routes(app):
        for module in discover_modules("app.core"):
            app.include_module(module)

``utils/`` helpers (including this module) never import business code —
only each module's public ``router`` attribute is touched.
"""

from __future__ import annotations

from collections.abc import Iterator
from importlib import import_module
from pathlib import Path

from neurocad_dev.core.module import Module

__all__ = ["discover_modules", "iter_module_names", "load_module"]

_SKIP_PREFIXES = ("_", ".")


def iter_module_names(package: str) -> Iterator[tuple[str, str]]:
    """Yield ``(name, dotted_path)`` for every module package, sorted by name."""
    try:
        root = import_module(package)
    except ImportError as exc:
        raise ModuleNotFoundError(
            f"module root '{package}' is not importable — pass the dotted path "
            f"of the package that contains your modules"
        ) from exc

    for entry in sorted(Path(root.__path__[0]).iterdir(), key=lambda p: p.name):
        if not entry.is_dir() or entry.name.startswith(_SKIP_PREFIXES):
            continue
        if not entry.joinpath("__init__.py").is_file():
            raise ImportError(
                f"module directory '{package}/{entry.name}' has no __init__.py — "
                "every module must be a package exporting 'router'"
            )
        yield entry.name, f"{package}.{entry.name}"


def load_module(package: str, name: str) -> Module:
    """Import one module package and wrap its ``router`` into a :class:`Module`."""
    dotted = f"{package}.{name}"
    imported = import_module(dotted)
    router = getattr(imported, "router", None)
    if router is None:
        raise AttributeError(
            f"module '{dotted}' does not export 'router' from __init__.py"
        )
    return Module(name=name, router=router)


def discover_modules(package: str) -> list[Module]:
    """Load every module package under ``package`` in alphabetical order."""
    modules: list[Module] = []
    seen: set[str] = set()
    for name, _dotted in iter_module_names(package):
        if name in seen:  # pragma: no cover - iter_module_names is unique by fs
            raise ValueError(f"module '{name}' discovered twice")
        seen.add(name)
        modules.append(load_module(package, name))
    return modules
