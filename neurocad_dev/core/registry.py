# neurocad_dev/core/registry.py

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from fastapi import FastAPI

if TYPE_CHECKING:
    from neurocad_dev.core.module import Module

logger = logging.getLogger("neurocad_dev.modules")

def _segments(path: str) -> list[str]:
    """Path split into segments, ``{param}`` kept as is."""
    return [seg for seg in path.strip("/").split("/") if seg]


def _covers(dynamic: str, static: str) -> bool:
    """Would a request for ``static`` match ``dynamic``?

    Segment by segment: a ``{param}`` segment accepts any literal, everything
    else must be equal. ``/orders/{id}`` covers ``/orders/summary``, but not
    ``/orders/summary/detail``.
    """
    want, got = _segments(dynamic), _segments(static)
    if len(want) != len(got):
        return False
    return all(
        expected.startswith("{") or expected == actual for expected, actual in zip(want, got)
    )


def _has_param(path: str) -> bool:
    return any(seg.startswith("{") for seg in _segments(path))


def _shadowed_routes(app: FastAPI, module: Module) -> list[tuple[str, str, str]]:
    """``(static, dynamic, method)`` where an earlier route swallows a later one.

    FastAPI matches in declaration order. A route declared *after* a
    parameterised one that covers it never runs: ``/orders/{id}`` followed by
    ``/orders/summary`` sends "summary" into ``id``. Both orders are checked —
    inside the module and against routes other modules already registered.
    """
    def entries(routes: object) -> list[tuple[str, set[str]]]:
        found: list[tuple[str, set[str]]] = []
        for route in routes:  # type: ignore[union-attr]
            path = getattr(route, "path", None)
            methods = getattr(route, "methods", None)
            if path and methods:
                found.append((path, set(methods)))
        return found

    earlier_app = entries(app.router.routes)
    module_routes = entries(module.router.routes)

    found: list[tuple[str, str, str]] = []
    for index, (path, methods) in enumerate(module_routes):
        if _has_param(path):
            continue  # a parameterised route is meant to catch what comes later
        # (a) inside the module itself
        candidates = module_routes[:index] + earlier_app
        # (b) against everything registered before
        for earlier_path, earlier_methods in candidates:
            if not _has_param(earlier_path) or not _covers(earlier_path, path):
                continue
            for method in sorted(methods & earlier_methods):
                found.append((path, earlier_path, method))
    return found


class App(FastAPI):
    def __init__(self, **kwargs) -> None:
        super().__init__(**kwargs)
        self._modules: dict[str, Module] = {}

    def include_module(self, module: Module) -> None:
        if module.name in self._modules:
            raise ValueError(f"Module '{module.name}' already registered")
        self._modules[module.name] = module
        shadowed = _shadowed_routes(self, module)
        self.include_router(module.router, prefix=module.prefix)
        for static, dynamic, method in shadowed:
            # a static path declared after "{param}" is never reached: FastAPI
            # matches in declaration order. Not fatal — the module may intend a
            # catch-all — but silence here costs hours later.
            logger.warning(
                "module %s: route %s %s is shadowed by %s declared earlier — "
                "declare the static route first",
                module.name,
                method.upper(),
                static,
                dynamic,
            )

    @property
    def modules(self) -> dict[str, Module]:
        return dict(self._modules)
