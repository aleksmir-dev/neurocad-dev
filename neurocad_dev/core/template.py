"""Project templates: in-package file sets rendered into a new project.

A :class:`Template` is a named tree of :class:`TemplateFile` entries. The
engine that turns a template into files on disk lives in
:mod:`neurocad_dev.utils.template_render`; the CLI in
:mod:`neurocad_dev.cli`.

Templates are static data — no logic, no side effects at import.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class TemplateFile:
    """One file of a template.

    ``path`` is relative to the project root and may contain
    ``{{ placeholders }}``. ``content`` is rendered with the same
    placeholders. ``executable`` sets the +x bit after writing.
    """

    path: str
    content: str
    executable: bool = False


@dataclass(frozen=True)
class Template:
    """A named set of files, e.g. the full ``back + front + deploy`` project."""

    name: str
    description: str = ""
    files: tuple[TemplateFile, ...] = field(default_factory=tuple)

    @property
    def paths(self) -> tuple[str, ...]:
        return tuple(f.path for f in self.files)
