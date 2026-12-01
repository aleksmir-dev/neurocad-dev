# neurocad_dev/core/registry.py

from __future__ import annotations

from typing import TYPE_CHECKING

from fastapi import FastAPI

if TYPE_CHECKING:
    from neurocad_dev.core.module import Module


class App(FastAPI):
    def __init__(self, **kwargs) -> None:
        super().__init__(**kwargs)
        self._modules: dict[str, Module] = {}

    def include_module(self, module: Module) -> None:
        if module.name in self._modules:
            raise ValueError(f"Module '{module.name}' already registered")
        self._modules[module.name] = module
        self.include_router(module.router, prefix=module.prefix)

    @property
    def modules(self) -> dict[str, Module]:
        return dict(self._modules)
