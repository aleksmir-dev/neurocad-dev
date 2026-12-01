# neurocad_dev/core/discovery.py

"""Module discovery: register every package under a directory.

Conventions (Part 3 of the spec):

* modules live flat — one folder per module, unique names, no nesting;
* the API prefix equals the module name (``core/users`` -> ``/users``);
* a module is one of two shapes:

  - a package: ``core/users/__init__.py`` exports ``router``;
  - a *namespace* module for projects that never use ``__init__.py``:
    ``core/_nsp_users/users/module.py`` (or ``core/_nsp_users/users.py``)
    exports ``router``; the ``_nsp_`` prefix is dropped from the name;

* registration order is alphabetical — deterministic startup;
* fail fast: a folder that is neither shape, one without ``router``, or a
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
from typing import Any

from neurocad_dev.core.module import Module

__all__ = ["NO_INIT_PREFIX", "discover_modules", "iter_module_names", "load_module"]

# Module folders that need no __init__.py: a folder named with this prefix is
# still a module, its __init__ is optional. The prefix is stripped from the name.
NO_INIT_PREFIX = "_nsp_"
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

    for entry, name, flat in _iter_entries(Path(root.__path__[0])):
        if not flat and not entry.joinpath("__init__.py").is_file():
            raise ImportError(
                f"module directory '{package}/{entry.name}' has no __init__.py — "
                "either add one exporting 'router', or name the folder "
                f"'{NO_INIT_PREFIX}{name}' to point at the module by path"
            )
        yield name, f"{package}.{entry.name}"


def load_module(package: str, name: str) -> Module:
    """Import one module and wrap its ``router`` into a :class:`Module`.

    Two kinds of module are accepted:

    * ``<folder>/__init__.py`` exporting ``router`` — the classic package;
    * ``_nsp_<folder>/`` where ``<folder>`` itself has no ``__init__.py`` — the
      module is then ``<folder>/module.py`` (or a single ``<folder>.py`` next to
      it), and ``router`` (plus optional ``TITLE``/``VERSION``) is looked up
      there. ``python-dotenv``, ``celery`` and others use this "namespace"
      style, so a project living by "no __init__.py" still works.
    """
    flat = name.startswith(NO_INIT_PREFIX)
    if not flat:
        root = import_module(package)
        flat = (Path(root.__path__[0]) / f"{NO_INIT_PREFIX}{name}").is_dir()
    dotted = f"{package}.{name}"
    if flat:
        target = name[len(NO_INIT_PREFIX) :] if name.startswith(NO_INIT_PREFIX) else name
        imported = _import_flat(package, target)
        module_name = target
    else:
        imported = import_module(dotted)
        module_name = name
    router = getattr(imported, "router", None)
    if router is None:
        where = f"{module_name}/module.py" if flat else "__init__.py"
        raise AttributeError(f"module '{dotted}' does not export 'router' ({where})")
    return Module(name=module_name, router=router)


def _iter_entries(root: Path) -> Iterator[tuple[Path, str, bool]]:
    """``(path, module name, is namespace-style)`` for every folder under ``root``."""
    for entry in sorted(root.iterdir(), key=lambda p: p.name):
        if not entry.is_dir() or entry.name.startswith("."):
            continue
        if entry.name.startswith(NO_INIT_PREFIX):
            yield entry, entry.name[len(NO_INIT_PREFIX) :], True
        elif not entry.name.startswith("_"):
            yield entry, entry.name, False


def _import_flat(package: str, target: str) -> Any:
    """Import ``<package>/_nsp_<target>/<target>/{module.py,__init__.py}`` or ``<target>.py``."""
    candidates = (
        f"{package}.{NO_INIT_PREFIX}{target}.{target}.module",
        f"{package}.{NO_INIT_PREFIX}{target}.{target}",
        f"{package}.{NO_INIT_PREFIX}{target}.module",
    )
    errors: list[str] = []
    for dotted in candidates:
        try:
            return import_module(dotted)
        except ImportError as exc:
            errors.append(f"{dotted}: {exc}")
    raise ImportError(
        f"cannot import module '{target}' — expected "
        f"{package}/{NO_INIT_PREFIX}{target}/{target}/module.py or "
        f"{package}/{NO_INIT_PREFIX}{target}/{target}.py\n" + "\n".join(errors)
    )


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
