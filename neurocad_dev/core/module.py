# neurocad_dev/core/module.py

from __future__ import annotations

from dataclasses import dataclass

from fastapi import APIRouter


@dataclass
class Module:
    """A self-contained piece of an application: router + mount prefix."""

    name: str
    router: APIRouter
    prefix: str = ""
