# neurocad_dev/core/discovery.py

"""Module discovery: register every package under a directory.

Conventions (Part 3 of the spec):

* modules live flat — one folder per module, unique names, no nesting;
* the API prefix equals the module name (``core/users`` -> ``/users``);
* a module is a folder that either

  - has ``__init__.py`` exporting ``router`` (classic package), or
  - is named ``_nsp_<name>`` and keeps the code in ``<name>/module.py`` or
    ``<name>.py`` inside it — no ``__init__.py`` anywhere. The prefix is
    dropped from the name;

  A folder with neither shape is ignored, never fatal: a forgotten file cannot
  bring the app down, it just means "not a module yet".

  Why the marker for the second shape: without ``__init__.py`` Python turns the
  folder into a *namespace package*, and ``import core.users`` yields the folder
  object, not ``module.py`` — ``router`` is never found. Discovery imports the
  file by path instead, which always works; the marker is what makes that
  explicit rather than accidental. Files inside a module import each other with
  relative imports (``from .db import ...``), which work without any marker;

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

import importlib.util
import sys
from collections.abc import Iterator
from importlib import import_module
from pathlib import Path
from typing import Any

from neurocad_dev.core.module import Module

__all__ = ["NO_INIT_PREFIX", "discover_modules", "has_code", "iter_module_names", "load_module"]

# Optional marker for "this folder is a module, no __init__.py needed".
# Only needed when several module folders share one root *and* none of them has
# an __init__.py: then Python would make the root itself a namespace package and
# a plain ``import`` of a sibling would fail. The prefix is dropped from the name.
NO_INIT_PREFIX = "_nsp_"
_SKIP_PREFIXES = ("_", ".")
MODULE_ENTRY = "module.py"


def iter_module_names(package: str) -> Iterator[tuple[str, str]]:
    """Yield ``(name, dotted path of the folder)`` for every module, sorted.

    ``name`` is the module name (``_nsp_`` stripped); the dotted path is about
    the folder on disk, which is what the importer needs.
    """
    try:
        root = import_module(package)
    except ImportError as exc:
        raise ModuleNotFoundError(
            f"module root '{package}' is not importable — pass the dotted path "
            f"of the package that contains your modules"
        ) from exc

    root_dir = Path(root.__path__[0])
    for entry, name, marked in _iter_entries(root_dir):
        if entry.joinpath("__init__.py").is_file():
            yield name, f"{package}.{entry.name}"
            continue

        module_entry = has_code(entry, name, root_dir)
        if module_entry and not marked:
            # Without __init__.py Python treats the folder as a namespace package:
            # `import core.users` returns the folder, not module.py, and `router`
            # is never found. The _nsp_ marker makes discovery import the file by
            # path, which always works — there is no half-working middle state.
            raise ImportError(
                f"module folder '{package}/{entry.name}' has no __init__.py — "
                f"rename it to '{NO_INIT_PREFIX}{name}' (recommended) or add an "
                f"__init__.py exporting 'router'"
            )
        if not module_entry:
            continue  # a plain folder is simply ignored, never fatal
        # the loader imports inside _nsp_<name>: <name>/module.py or <name>.py
        yield f"{NO_INIT_PREFIX}{name}", f"{package}.{entry.name}"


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
    dotted = f"{package}.{name}"
    flat = name.startswith(NO_INIT_PREFIX)
    if flat:
        target = name[len(NO_INIT_PREFIX) :]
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


def has_code(entry: Path, name: str, root: Path) -> bool:
    """Is there a ``router``-carrying file for the module folder ``entry``?

    Accepted layouts (``name`` without the ``_nsp_`` prefix):

    * ``<entry>/module.py``           — one module, no sub-folder;
    * ``<entry>/<name>.py``           — the same, as a single file;
    * ``<entry>/<name>/module.py``    — a package-like folder, still no __init__;
    * ``<root>/<name>.py``            — a plain ``<name>/`` folder sitting next to
      ``<name>.py`` file.
    """
    return any(
        candidate.is_file()
        for candidate in (
            entry / MODULE_ENTRY,
            entry / f"{name}.py",
            entry / name / MODULE_ENTRY,
            root / f"{name}.py",
        )
    )


def _iter_entries(root: Path) -> Iterator[tuple[Path, str, bool]]:
    """``(path, module name, marked with _nsp_)`` for every folder under ``root``."""
    for entry in sorted(root.iterdir(), key=lambda p: p.name):
        if not entry.is_dir() or entry.name.startswith("."):
            continue
        if entry.name.startswith(NO_INIT_PREFIX):
            yield entry, entry.name[len(NO_INIT_PREFIX) :], True
        elif not entry.name.startswith("_"):
            yield entry, entry.name, False


def _import_flat(package: str, target: str) -> Any:
    """Import the code of a ``_nsp_<target>`` module without relying on packages.

    A folder holding ``module.py`` and no ``__init__.py`` is a *namespace*
    package for Python: ``import …users`` returns the folder object and never
    runs ``module.py``. So the file is loaded straight from disk; files next to
    it are importable through ``from .x import y`` because the synthetic
    ``__package__`` points at ``<package>._nsp_<target>.<target>``.
    """
    root = Path(import_module(package).__path__[0]) / f"{NO_INIT_PREFIX}{target}"
    candidates = (root / target / MODULE_ENTRY, root / f"{target}.py", root / MODULE_ENTRY)
    for path in candidates:
        if not path.is_file():
            continue
        dotted = f"{package}.{NO_INIT_PREFIX}{target}." + (
            f"{target}.{path.stem}" if path.parent is root / target else path.stem
        )
        spec = importlib.util.spec_from_file_location(
            dotted,
            path,
            submodule_search_locations=[str(path.parent)] if path.name == MODULE_ENTRY else None,
        )
        if spec is None or spec.loader is None:  # pragma: no cover - defensive
            continue
        module = importlib.util.module_from_spec(spec)
        # registered before execution so that cyclic imports inside the module
        # see a partially initialised module instead of importing it twice
        sys.modules[dotted] = module
        spec.loader.exec_module(module)
        return module
    raise ImportError(
        f"cannot import module '{target}' — expected "
        f"{package}/{NO_INIT_PREFIX}{target}/{target}/module.py or "
        f"{package}/{NO_INIT_PREFIX}{target}/{target}.py or "
        f"{package}/{NO_INIT_PREFIX}{target}/module.py"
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
