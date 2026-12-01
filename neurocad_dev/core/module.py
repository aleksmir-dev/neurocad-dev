# neurocad_dev/core/module.py

from __future__ import annotations

from dataclasses import dataclass, field
from types import ModuleType

from fastapi import APIRouter


@dataclass
class Module:
    """A self-contained piece of an application: router + mount prefix."""

    name: str
    router: APIRouter
    prefix: str = ""
    #: the imported document that defined ``router`` — it may carry
    #: ``TITLE``/``VERSION`` for the module catalogue; not part of the contract
    document: ModuleType | None = field(default=None, repr=False, compare=False)
