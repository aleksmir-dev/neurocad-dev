# neurocad_dev/core/discovery.py

"""Module discovery: every folder under a module root is a module.

Conventions:

* modules live flat — one folder per module, unique names, no nesting;
* the API prefix equals the module name (``app/core/users`` -> ``/users``);
* ``__init__.py`` is **optional**:

  - with it, the folder is a regular package and its ``__init__.py`` (or
    ``module.py`` / ``<name>.py`` inside) must export ``router``;
  - without it, the code is ``<folder>/module.py`` or ``<folder>/<name>.py``,
    and that file exports ``router``. Nothing else is required;

* registration order is alphabetical — deterministic startup;
* a folder is a module when its name is a valid identifier and it holds code to
  import. Folders without module code (``utils/`` with helpers,
  ``__pycache__``) are skipped silently — a forgotten file must not bring the
  app down. A module that has code but no ``router`` fails fast.

Without ``__init__.py`` Python treats the folder as a *namespace package*, so a
plain ``import app.core.users`` yields the folder object and never runs
``module.py``. Such modules are therefore loaded straight from their file with
``__package__`` set to ``<root>.<name>``, which keeps relative imports inside
the module (``from .db import ...``) working.

Typical ``app/utils/routes.py`` in a project::

    from neurocad_dev.core.discovery import discover_modules

    def setup_routes(app):
        for module in discover_modules("app.core"):
            app.include_module(module)
"""

from __future__ import annotations

import importlib.util
import sys
from collections.abc import Iterator
from importlib import import_module
from pathlib import Path
from typing import Any

from neurocad_dev.core.module import Module

__all__ = [
    "MODULE_ENTRY",
    "discover_modules",
    "has_code",
    "iter_module_names",
    "load_module",
]

#: File that holds the code of a module without ``__init__.py``.
MODULE_ENTRY = "module.py"
#: Optional folder with the module's screen: ``<module>/front/entry.tsx``.
FRONT_DIR = "front"
FRONT_ENTRY = "entry.tsx"
_SKIP_PREFIXES = ("_", ".")


def has_code(entry: Path, name: str) -> bool:
    """Does the module folder ``entry`` contain importable module code?

    Accepted: ``<entry>/__init__.py``, ``<entry>/module.py`` and
    ``<entry>/<name>.py``.
    """
    return any(
        candidate.is_file()
        for candidate in (entry / "__init__.py", entry / MODULE_ENTRY, entry / f"{name}.py")
    )


def _code_file(entry: Path, name: str) -> Path | None:
    """The file to load for a module without ``__init__.py``, if there is one."""
    for candidate in (entry / MODULE_ENTRY, entry / f"{name}.py"):
        if candidate.is_file():
            return candidate
    return None


def _root_dirs(package: str) -> list[Path]:
    """All physical roots of the package (namespace packages can have many).

    ``app.core`` может быть namespace-пакетом сразу из нескольких мест:
    проект кладёт свои модули в ``app/core`` рядом с собой, а установленная
    библиотека (например ``assistent``) добавляет свои. Первый корень
    главнее: при одинаковых именах модулей выигрывает проект.
    """
    try:
        imported = import_module(package)
    except ImportError as exc:
        raise ModuleNotFoundError(
            f"module root '{package}' is not importable — pass the dotted path "
            f"of the package that contains your modules"
        ) from exc
    roots: list[Path] = []
    for entry in imported.__path__:
        path = Path(entry)
        if path.is_dir() and path not in roots:
            roots.append(path)
    return roots


def _iter_root_entries(package: str) -> Iterator[tuple[str, str, Path]]:
    """Yield ``(name, dotted, dir)`` across every root; first root wins a name."""
    seen: set[str] = set()
    for root in _root_dirs(package):
        for entry in sorted(root.iterdir(), key=lambda p: p.name):
            if not entry.is_dir() or entry.name.startswith(_SKIP_PREFIXES):
                continue
            if not entry.name.isidentifier():
                continue  # "my-module" cannot be imported by name: not a module
            if entry.name in seen:
                continue  # проект переопределяет модуль библиотеки
            if not has_code(entry, entry.name):
                continue  # a folder of helpers, not a module — nothing to register
            seen.add(entry.name)
            yield entry.name, f"{package}.{entry.name}", entry


def iter_module_names(package: str) -> Iterator[tuple[str, str]]:
    """Yield ``(name, dotted path)`` for every module folder, sorted by name."""
    for name, dotted, _entry in _iter_root_entries(package):
        yield name, dotted


def front_entries(package: str) -> dict[str, Path]:
    """``{module: entry file}`` for modules that ship a screen.

    A module may carry its own UI: ``<module>/front/entry.tsx`` next to its
    router. Copy the folder and the screen is picked up — no registry file has
    to be edited anywhere. The entry file is bundled by Vite through a glob
    (see ``neurocad_dev/front/src/lib/modules.ts``).
    """
    entries: dict[str, Path] = {}
    for name, _dotted, entry in _iter_root_entries(package):
        candidate = entry / FRONT_DIR / FRONT_ENTRY
        if candidate.is_file():
            entries[name] = candidate
    return entries


def _module_dir(package: str, name: str) -> Path:
    """Folder of the module ``name`` across the roots of ``package``."""
    for root in _root_dirs(package):
        entry = root / name
        if entry.is_dir() and has_code(entry, name):
            return entry
    raise ImportError(f"module folder '{package}/{name}' has no code to import")


def load_module(package: str, name: str) -> Module:
    """Import one module folder and wrap its ``router`` into a :class:`Module`."""
    entry = _module_dir(package, name)
    has_inits = entry.joinpath("__init__.py").is_file()
    if has_inits:
        imported: Any = import_module(f"{package}.{name}")
        if getattr(imported, "router", None) is None and _code_file(entry, name) is not None:
            # `touch orders/__init__.py` is a reflex, and it silently turns the
            # module into a package whose __init__ has no router: say so instead
            # of a bare AttributeError that looks like a library bug
            raise ImportError(
                f"module '{package}/{name}': __init__.py exists but exports no 'router', "
                f"while {_code_file(entry, name).name} does — remove "
                f"{entry.name}/__init__.py (a module folder needs only module.py), "
                f"or move 'router' into __init__.py and delete module.py"
            )
    else:
        code = _code_file(entry, name)
        if code is None:
            raise ImportError(f"module folder '{package}/{name}' has no code to import")
        imported = _load_module_file(f"{package}.{name}", code, entry)
    router = getattr(imported, "router", None)
    if router is None:
        raise AttributeError(f"module '{package}.{name}' does not export 'router'")
    # the imported document is kept: it may carry TITLE/VERSION for the catalogue
    # точки расширения: SLOTS (объявить) и EXTENDS (вписаться) — реестр core.slots
    try:
        from neurocad_dev.core import slots as _slots

        _slots.collect_from_document(imported, name)
    except Exception:  # noqa: BLE001 — слоты не должны ломать загрузку модуля
        pass
    return Module(name=name, router=router, document=imported)


def _load_module_file(dotted: str, path: Path, folder: Path) -> Any:
    """Import a module file without relying on it being a package.

    The document is registered under **two** names:

    * ``dotted`` — as the module itself (``app.core.orders``);
    * ``dotted + "." + path.stem"`` — as its own file (``app.core.orders.module``).

    The second one matters: a sibling like ``route.py`` doing
    ``from .module import router`` asks the import system for
    ``app.core.orders.module``. Without that key Python cannot see the already
    running file and executes ``module.py`` a **second** time, creating a new
    router; routes registered by ``route.py`` then land on a router nobody
    includes, and the module is silently empty. Both names point at the very
    same object, so aliasing is not duplicated work.
    """
    # already imported (create_app did it, now the catalogue asks again): reuse
    # that object. Loading the file a second time would build a new router and
    # run its top-level code twice — e.g. register_provider -> Conflict.
    for key in (dotted, f"{dotted}.{path.stem}"):
        existing = sys.modules.get(key)
        if existing is not None and getattr(existing, "__file__", None) == str(path):
            return existing

    spec = importlib.util.spec_from_file_location(
        dotted, path, submodule_search_locations=[str(folder)]
    )
    if spec is None or spec.loader is None:  # pragma: no cover - defensive
        raise ImportError(f"cannot load module '{dotted}' from {path}")
    module = importlib.util.module_from_spec(spec)
    # registered before execution so relative imports inside the module and its
    # own files (subscribe/db.py) resolve while it is still initialising
    sys.modules[dotted] = module
    sys.modules[f"{dotted}.{path.stem}"] = module
    try:
        spec.loader.exec_module(module)
    except BaseException:
        # a module that failed to import must not leave a half-initialised
        # object behind: the next attempt would silently reuse it
        sys.modules.pop(dotted, None)
        sys.modules.pop(f"{dotted}.{path.stem}", None)
        raise
    return module


def discover_modules(package: str) -> list[Module]:
    """Load every module folder under ``package`` in alphabetical order."""
    return [load_module(package, name) for name, _dotted in iter_module_names(package)]
