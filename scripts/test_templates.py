"""Tests for the in-package project template and the init renderer.

Run from the repository root::

    python scripts/test_templates.py      (no pytest needed)
    pytest scripts/test_templates.py      (if pytest is installed)
"""

from __future__ import annotations

import tempfile
from pathlib import Path

from neurocad_dev.cli import build_context, main, slugify
from neurocad_dev.core.template import Template, TemplateFile
from neurocad_dev.utils.template_render import (
    DOTFILE_PREFIX,
    PLACEHOLDER,
    TemplateError,
    load_template,
    render_template,
    render_text,
)

CONTEXT = {
    "project_name": "acme_shop",
    "project_title": "Acme Shop",
    "project_host": "shop.example.com",
    "app_module": "app",
}


def test_render_text() -> None:
    assert render_text("hi {{name}}!", {"name": "x"}) == "hi x!"
    assert render_text("hi {{ name }}!", {"name": "x"}) == "hi x!"
    # JSX braces are not placeholders
    assert render_text("style={{ a: 1 }}", {}) == "style={{ a: 1 }}"
    try:
        render_text("{{ missing }}", {})
    except TemplateError as exc:
        assert "missing" in str(exc)
    else:
        raise AssertionError("unknown placeholder must raise TemplateError")


def test_dotfiles_are_restored() -> None:
    template = Template(
        name="t",
        files=(TemplateFile(path=f"back/{DOTFILE_PREFIX}gitignore", content="ok"),),
    )
    with tempfile.TemporaryDirectory() as tmp:
        render_template(template, CONTEXT, Path(tmp))
        assert (Path(tmp) / "back" / ".gitignore").read_text() == "ok"


def test_jsx_files_are_not_rendered() -> None:
    template = Template(
        name="t",
        files=(
            TemplateFile(path="a.tsx", content="<p style={{ x: 1 }}>"),
            TemplateFile(path="a.md", content="{{project_title}}"),
        ),
    )
    with tempfile.TemporaryDirectory() as tmp:
        render_template(template, CONTEXT, Path(tmp))
        assert (Path(tmp) / "a.tsx").read_text() == "<p style={{ x: 1 }}>"
        assert (Path(tmp) / "a.md").read_text() == "Acme Shop"


def test_refuses_to_overwrite() -> None:
    template = Template(name="t", files=(TemplateFile(path="x.txt", content="1"),))
    with tempfile.TemporaryDirectory() as tmp:
        render_template(template, CONTEXT, Path(tmp))
        try:
            render_template(template, CONTEXT, Path(tmp))
        except TemplateError:
            pass
        else:
            raise AssertionError("existing file must block without --force")
        render_template(template, CONTEXT, Path(tmp), force=True)


def test_packaged_project_template() -> None:
    template = load_template("project")
    paths = set(template.paths)

    required = {
        "Makefile",
        "README.md",
        ".gitignore",
        "back/pyproject.toml",
        "back/.alembic.ini",
        "back/alembic/env.py",
        "back/alembic/script.py.mako",
        "back/app/main.py",
        "back/app/utils/routes.py",
        "back/app/utils/db.py",
        "back/app/core/health/__init__.py",
        "back/app/core/health/router.py",
        "front/package.json",
        "front/src/core/health/index.tsx",
        "front/src/utils/router.tsx",
        "front/src/shared/components/Button.tsx",
        "deploy/systemd/{{project_name}}-backend.service",
        "deploy/nginx/{{project_name}}.conf",
        "deploy/scripts/deploy.sh",
        "deploy/scripts/install.sh",
        "deploy/scripts/migrate.sh",
    }
    assert required <= paths, sorted(required - paths)

    assert not any("__pycache__" in p or p.endswith(".pyc") for p in paths)
    assert not any(p.startswith("templates") for p in paths)

    rendered_exts = {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"}
    for file in template.files:
        if Path(file.path).suffix in rendered_exts:
            continue
        for match in PLACEHOLDER.finditer(file.content):
            assert match.group(1) in CONTEXT, f"{file.path}: unknown {match.group(0)}"

    with tempfile.TemporaryDirectory() as tmp:
        target = Path(tmp) / "acme_shop"
        written = render_template(template, CONTEXT, target)
        assert len(written) == len(template.files)

        config = (target / "back" / "app" / "utils" / "config.py").read_text()
        assert 'APP_TITLE: str = "Acme Shop"' in config

        service = (target / "deploy" / "systemd" / "acme_shop-backend.service").read_text()
        assert "/opt/acme_shop/back/current" in service
        for script in ("deploy", "install", "migrate", "backup"):
            path = target / "deploy" / "scripts" / f"{script}.sh"
            assert path.is_file(), script
            assert path.stat().st_mode & 0o111, f"{script}.sh is not executable"

        # Systemd/nginx configs are owned by the repo and linked by install.sh.
        assert (target / "deploy" / "systemd" / "acme_shop-backend.service").is_file()
        assert (target / "deploy" / "nginx" / "acme_shop.conf").is_file()
        install_sh = (target / "deploy" / "scripts" / "install.sh").read_text()
        assert "ln -sfn" in install_sh and "/etc/systemd/system/" in install_sh
        assert (target / "back" / ".env.example").is_file()


def test_cli_init() -> None:
    assert slugify("My Great App") == "my_great_app"
    try:
        build_context("Bad-Name")
    except ValueError:
        pass
    else:
        raise AssertionError("invalid project name must raise")

    with tempfile.TemporaryDirectory() as tmp:
        target = Path(tmp) / "my_app"
        assert main(["init", str(target), "--title", "My App"]) == 0
        assert (target / "Makefile").is_file()
        assert (target / "back" / "app" / "main.py").is_file()
        assert 'APP_TITLE: str = "My App"' in (
            target / "back" / "app" / "utils" / "config.py"
        ).read_text()
        # A second init refuses to touch a non-empty directory.
        assert main(["init", str(target)]) == 1


if __name__ == "__main__":
    test_render_text()
    test_dotfiles_are_restored()
    test_jsx_files_are_not_rendered()
    test_refuses_to_overwrite()
    test_packaged_project_template()
    test_cli_init()
    print("test_templates: OK")
