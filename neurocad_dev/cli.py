"""Command line entry point: ``neurocad-dev <command>``.

Commands
--------
``init <path> [--title TITLE] [--name NAME] [--host HOST] [--force]``
    Render the packaged project template into ``<path>``.

The template ships inside the wheel (``neurocad_dev/templates/project``), so a
plain ``pip install neurocad-dev`` is enough: no repository checkout needed.
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

from neurocad_dev.utils.template_render import (
    TemplateError,
    packaged_templates_dir,
    render_package_template,
)
from neurocad_dev.version import __version__

__all__ = ["main", "build_context", "slugify"]

_NAME_RE = re.compile(r"^[a-z][a-z0-9_]*$")
_MODULE_RE = re.compile(r"^[a-z][a-z0-9_]*$")


def slugify(value: str) -> str:
    """``My Great App`` -> ``my_great_app`` (for app_module / project_name)."""
    slug = re.sub(r"[^a-z0-9]+", "_", value.lower()).strip("_")
    slug = re.sub(r"_+", "_", slug)
    return slug or "app"


def build_context(
    project_name: str,
    *,
    title: str | None = None,
    host: str = "localhost",
    app_module: str = "app",
) -> dict[str, str]:
    """Validate user input and produce the template placeholder mapping."""
    if not _NAME_RE.match(project_name):
        raise ValueError(
            f"invalid project name {project_name!r}: use [a-z][a-z0-9_]* "
            "(it becomes a systemd unit, /opt/<name> and /etc/<name>)"
        )
    if not _MODULE_RE.match(app_module):
        raise ValueError(f"invalid app module {app_module!r}: use [a-z][a-z0-9_]*")
    return {
        "project_name": project_name,
        "project_title": title or project_name.replace("_", " ").title(),
        "project_host": host,
        "app_module": app_module,
    }


def _cmd_init(args: argparse.Namespace) -> int:
    target = Path(args.path).expanduser().resolve()
    if target.exists() and any(target.iterdir()) and not args.force:
        print(
            f"refusing to write into non-empty {target} (use --force)",
            file=sys.stderr,
        )
        return 1

    try:
        context = build_context(
            args.name or slugify(target.name),
            title=args.title,
            host=args.host,
            app_module=args.app_module,
        )
        written = render_package_template(context, target, name=args.template, force=args.force)
    except (TemplateError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    shown = sorted(p.relative_to(target).as_posix() for p in written)
    print(f"Created {len(shown)} files in {target}")
    print(f"  project: {context['project_name']}  host: {context['project_host']}")
    print()
    print("Next steps:")
    print(f"  cd {target}")
    print("  cp back/.env.example back/.env          # set SECRET_KEY")
    print("  make install && make dev-back           # http://127.0.0.1:8000/docs")
    print("  make dev-front                          # http://127.0.0.1:5173")
    return 0


def _cmd_templates(_: argparse.Namespace) -> int:
    root = packaged_templates_dir()
    names = sorted(p.name for p in root.iterdir() if p.is_dir())
    for name in names:
        print(name)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="neurocad-dev",
        description="NeuroCad scaffold: create and manage modular FastAPI apps.",
    )
    parser.add_argument("--version", action="version", version=f"neurocad-dev {__version__}")
    sub = parser.add_subparsers(dest="command", required=True)

    init = sub.add_parser("init", help="create a new project from a template")
    init.add_argument("path", help="target directory")
    init.add_argument("--title", help="human readable title (defaults from path)")
    init.add_argument("--name", help="project name for /opt, /etc, systemd (default: from path)")
    init.add_argument("--host", default="localhost", help="production host for nginx")
    init.add_argument("--app-module", default="app", help="Python package name of the backend")
    init.add_argument("--template", default="project", help="template name (default: project)")
    init.add_argument("--force", action="store_true", help="overwrite existing files")
    init.set_defaults(func=_cmd_init)

    templates = sub.add_parser("templates", help="list available templates")
    templates.set_defaults(func=_cmd_templates)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
