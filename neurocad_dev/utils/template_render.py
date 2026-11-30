"""Template rendering: ``{{ placeholder }}`` substitution over a template tree.

Two sources are supported:

* :func:`render_template` — a :class:`~neurocad_dev.core.template.Template`
  object held in memory (built by the caller);
* :func:`load_template` / :func:`render_package_template` — a directory of
  files shipped inside this package under ``neurocad_dev/templates/``.

Placeholders use ``{{ name }}`` (spaces optional) and are replaced in both
paths and contents. An unknown placeholder is a hard error — silent
empties hide typos.

Contents of ``*.ts``, ``*.tsx`` and ``*.js`` are **not** rendered: JSX uses
``style={{ ... }}`` and template literals `${...}`, and a template engine
inside JavaScript is a foot gun. They get no placeholders; put project
values into ``package.json`` / ``index.html`` / env files instead.

Because ``{{ pattern }}`` must remain writable in non-rendered files, and
``{` `` / ``}` `` are common in Python (the BOM dict) — the substitution
pattern lives below in ``PLACEHOLDER``. Docs and templates that describe it
should avoid typing the pattern out literally.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from pathlib import Path

from neurocad_dev.core.template import Template, TemplateFile

__all__ = [
    "TemplateError",
    "PLACEHOLDER",
    "RENDERED_SUFFIXES_EXCLUDED",
    "render_text",
    "render_template",
    "load_template",
    "render_package_template",
    "packaged_templates_dir",
    "IGNORED_PARTS",
]

PLACEHOLDER = re.compile(r"(?<!\{)\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}(?!\})")

#: Extensions whose contents are copied verbatim (no placeholder substitution).
RENDERED_SUFFIXES_EXCLUDED = frozenset({".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"})

#: Marker used to store dotfiles in the in-package template, so build tools
#: cannot strip them: ``__dot__gitignore`` -> ``.gitignore`` (prefix form, also
#: works for ``.env.example``) and ``alembic.ini__dot__`` -> ``.alembic.ini``
#: (suffix form, keeps the file extension so editors/linters see it).
DOTFILE_PREFIX = "__dot__"


class TemplateError(Exception):
    """A template could not be rendered or written."""


def _is_renderable(path: str) -> bool:
    return Path(path).suffix not in RENDERED_SUFFIXES_EXCLUDED


def render_text(text: str, context: Mapping[str, str]) -> str:
    """Substitute ``{{ name }}`` placeholders in ``text``."""

    def replace(match: re.Match[str]) -> str:
        key = match.group(1)
        try:
            return str(context[key])
        except KeyError:
            raise TemplateError(f"unknown placeholder '{key}' in template") from None

    return PLACEHOLDER.sub(replace, text)


def render_template(
    template: Template,
    context: Mapping[str, str],
    target: Path,
    *,
    force: bool = False,
) -> list[Path]:
    """Write every file of ``template`` into ``target``.

    Paths are rendered, parents created, ``executable`` honoured. Refuses
    to overwrite existing paths unless ``force`` is set. Contents of JS/TS
    files are copied verbatim (see :data:`RENDERED_SUFFIXES_EXCLUDED`).
    Returns the list of written paths.
    """
    target = Path(target)
    written: list[Path] = []

    for file in template.files:
        rel = Path(_normalise_rel(render_text(file.path, context)))
        if rel.is_absolute() or ".." in rel.parts:
            raise TemplateError(f"template path escapes target: {file.path!r}")
        destination = target / rel
        if destination.exists() and not force:
            raise TemplateError(f"{destination} already exists (use --force)")

    for file in template.files:
        rel = Path(_normalise_rel(render_text(file.path, context)))
        destination = target / rel
        destination.parent.mkdir(parents=True, exist_ok=True)
        content = render_text(file.content, context) if _is_renderable(rel.as_posix()) else file.content
        destination.write_text(content, encoding="utf-8")
        if file.executable:
            mode = destination.stat().st_mode
            destination.chmod(mode | 0o111)
        written.append(destination)

    return written


def packaged_templates_dir() -> Path:
    """Directory holding the in-package template tree.

    Dotfiles are stored with the ``__dot__`` prefix (``__dot__gitignore``
    -> ``.gitignore``) so build tools cannot drop them.
    """
    return Path(__file__).resolve().parent.parent / "templates"


def _normalise_segment(segment: str) -> str:
    # ``__dot__gitignore`` -> ``.gitignore``; ``alembic.ini__dot__`` -> ``.alembic.ini``
    if segment.startswith(DOTFILE_PREFIX):
        return "." + segment[len(DOTFILE_PREFIX):]
    if segment.endswith(DOTFILE_PREFIX):
        return "." + segment[: -len(DOTFILE_PREFIX)]
    return segment


def _normalise_rel(path: str) -> str:
    """Restore dotfiles in any segment (prefix or suffix form)."""
    return "/".join(_normalise_segment(segment) for segment in path.split("/"))


#: File and directory names never copied into a generated project.
IGNORED_PARTS: frozenset[str] = frozenset(
    {"__pycache__", ".git", ".venv", "venv", "node_modules", "dist", ".mypy_cache", ".pytest_cache"}
)


def _is_ignored_parts(parts: tuple[str, ...]) -> bool:
    if any(part in IGNORED_PARTS for part in parts):
        return True
    return any(part.endswith((".pyc", ".pyo", ".swp", "~")) for part in parts)


def load_template(name: str = "project", root: Path | None = None) -> Template:
    """Load a template directory as a :class:`Template`.

    ``root`` overrides the default in-package ``templates/`` directory
    (handy for tests). Files are read as UTF-8; ``*.sh`` and scripts under
    ``deploy/scripts`` are marked executable. Bytecode caches, VCS metadata
    and editor swap files are skipped so a stray ``__pycache__`` can never
    end up in a generated project.
    """
    base = Path(root) if root is not None else packaged_templates_dir()
    directory = base / name
    if not directory.is_dir():
        raise TemplateError(f"template '{name}' not found in {base}")

    files: list[TemplateFile] = []
    for path in sorted(p for p in directory.rglob("*") if p.is_file()):
        parts = path.relative_to(directory).parts
        if _is_ignored_parts(parts):
            continue
        rel = _normalise_rel(path.relative_to(directory).as_posix())
        executable = rel.endswith(".sh") or rel.startswith("deploy/scripts/")
        files.append(
            TemplateFile(
                path=rel,
                content=path.read_text(encoding="utf-8"),
                executable=executable,
            )
        )

    if not files:
        raise TemplateError(f"template '{name}' at {directory} is empty")
    return Template(name=name, files=tuple(files))


def render_package_template(
    context: Mapping[str, str],
    target: Path,
    *,
    name: str = "project",
    force: bool = False,
) -> list[Path]:
    """Load the packaged ``name`` template and write it into ``target``."""
    return render_template(load_template(name), context, target, force=force)
