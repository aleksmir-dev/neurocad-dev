# scripts/paths_header.py

#!/usr/bin/env python3
"""Add or refresh a "path from the project root" header in every file.

Header format (exactly as the project owner asked):

    # neurocad_dev/utils/config.py
    <blank line>
    ...rest of the file

Comment syntax follows the file type: ``#`` for Python/shell/YAML/TOML, ``//``
for TS/JS, ``/* */`` for CSS, ``<!-- -->`` for HTML, ``--`` for SQL, ``;;`` for
ini. JSON has no comment syntax, so nothing is inserted there.

HTML is the one exception to "first line": a comment before ``<!doctype>`` puts
browsers into quirks mode, so the header goes right after the doctype.

Paths are relative to the repository root (where ``pyproject.toml`` lives).

    python scripts/paths_header.py --write      # add / refresh headers
    python scripts/paths_header.py --check      # exit 1 if anything is missing
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEXT_SUFFIXES = {".py", ".ts", ".tsx", ".css", ".html", ".sh", ".md", ".yml", ".yaml", ".toml", ".mako"}
TEXT_NAMES = {".env.example", ".gitignore", "LICENSE", "py.typed", "README", "script.py.mako"}
SKIP_DIRS = {"node_modules", "dist", "__pycache__", ".venv", ".venv-dev", ".git", "build", "htmlcov"}
SKIP_PATHS = {"neurocad_dev/front/package-lock.json"}  # generated, huge, not hand-edited


def comment(path: str) -> str:
    """The header line for a file, in that file's comment syntax."""
    if path.endswith(".html"):
        return f"<!-- {path} -->"
    if path.endswith((".ts", ".tsx")):
        return f"// {path}"
    if path.endswith(".css"):
        return f"/* {path} */"
    if path.endswith(".sql"):
        return f"-- {path}"
    if path.endswith(".ini"):
        return f";; {path}"
    return f"# {path}"


def is_header(line: str) -> bool:
    stripped = line.strip()
    return any(
        re.fullmatch(pattern, stripped)
        for pattern in (
            r"#\s+\S.*",  # # path
            r"//\s+\S.*",  # // path
            r"/\*\s+\S.*\*/",  # /* path */
            r"<!--\s+\S.*-->",  # <!-- path -->
            r"--\s+\S.*",  # -- path
        )
    )


def candidates() -> list[Path]:
    out: list[Path] = []
    for path in sorted(ROOT.rglob("*")):
        if not path.is_file() or any(part in SKIP_DIRS for part in path.parts):
            continue
        rel = path.relative_to(ROOT).as_posix()
        if rel in SKIP_PATHS:
            continue
        if path.suffix in TEXT_SUFFIXES or path.name in TEXT_NAMES:
            out.append(path)
    return out


def with_header(path: Path) -> tuple[str, bool]:
    """Return (new text, changed?) for one file."""
    rel = path.relative_to(ROOT).as_posix()
    original = path.read_text(encoding="utf-8")
    lines = original.splitlines(keepends=True)
    wanted = comment(rel)

    if path.suffix == ".html":  # keep <!doctype> on the very first line
        if not lines or not lines[0].lstrip().lower().startswith("<!doctype"):
            raise SystemExit(f"{rel}: expected <!doctype> on line 1")
        body = lines[1:]
        if body and is_header(body[0]) and not body[0].lstrip().startswith("<!doctype"):
            body = body[1:]
            if body and not body[0].strip():
                body = body[1:]
        text = lines[0] + wanted + "\n\n" + "".join(body)
        return text, text != original

    if lines and is_header(lines[0]):
        body = lines[1:]
        if body and not body[0].strip():
            body = body[1:]
    else:
        body = lines
    # a shebang must stay the first line for the OS to honour it
    if lines and lines[0].startswith("#!"):
        shebang = lines[0]
        rest = lines[1:]
        if rest and is_header(rest[0]):
            rest = rest[1:]
            if rest and not rest[0].strip():
                rest = rest[1:]
        text = f"{shebang}{wanted}\n\n" + "".join(rest)
    else:
        text = f"{wanted}\n\n" + "".join(body)
    return text, text != original


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--write", action="store_true", help="add or refresh headers")
    group.add_argument("--check", action="store_true", help="fail when a header is missing")
    args = parser.parse_args()

    changed: list[str] = []
    missing: list[str] = []
    for path in candidates():
        text, diff = with_header(path)
        rel = path.relative_to(ROOT).as_posix()
        if diff:
            changed.append(rel)
            if args.write:
                path.write_text(text, encoding="utf-8")
        head = text.splitlines()[:2]
        ok = head and (head[0] == comment(rel) or (len(head) > 1 and head[1] == comment(rel)) and head[0].startswith("#!"))
        ok = ok or text.startswith("<!doctype")
        if not ok:
            missing.append(rel)

    if args.write:
        print(f"headers written: {len(changed)}")
        for rel in changed[:10]:
            print("  ", rel)
        if len(changed) > 10:
            print(f"   … and {len(changed) - 10} more")
        return 0

    if missing:
        print(f"missing headers: {len(missing)}")
        for rel in missing:
            print("  ", rel)
        return 1
    print("all files have a path header")
    return 0


if __name__ == "__main__":
    sys.exit(main())
