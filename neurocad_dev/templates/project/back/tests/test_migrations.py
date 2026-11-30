"""Alembic round-trip: upgrade to head, autogenerate for module models,
upgrade again, downgrade — all in a temp DB (never touches data/app.db).
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

BACK = Path(__file__).resolve().parents[1]
VERSIONS = BACK / "alembic" / "versions"


def _alembic(*args: str, url: str) -> subprocess.CompletedProcess[str]:
    env = {
        **os.environ,
        "SECRET_KEY": "test-secret-key-0123456789-0123456789ab",
        "DATABASE_URL": url,
    }
    return subprocess.run(
        [sys.executable, "-m", "alembic", "-c", ".alembic.ini", *args],
        cwd=BACK,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


def test_migrate_autogenerate_and_downgrade(tmp_path: Path) -> None:
    try:
        import alembic  # noqa: F401
    except ImportError:  # pragma: no cover
        return

    url = f"sqlite+aiosqlite:///{tmp_path / 'test.db'}"

    upgrade = _alembic("upgrade", "head", url=url)
    assert upgrade.returncode == 0, upgrade.stderr

    before = set(VERSIONS.rglob("*.py"))
    try:
        revision = _alembic("revision", "--autogenerate", "-m", "add demo note", url=url)
        assert revision.returncode == 0, revision.stderr

        created = set(VERSIONS.rglob("*.py")) - before
        assert created, "autogenerate must create a revision for app/core/*/models.py"
        # Nested year/month/day layout.
        created_path = next(iter(created))
        relative = created_path.relative_to(VERSIONS)
        assert len(relative.parts) == 4, relative  # YYYY/MM/DD/file.py

        apply_ = _alembic("upgrade", "head", url=url)
        assert apply_.returncode == 0, apply_.stderr

        down = _alembic("downgrade", "-1", url=url)
        assert down.returncode == 0, down.stderr
    finally:
        import shutil

        for path in set(VERSIONS.rglob("*.py")) - before:
            path.unlink()
            # drop the (now empty) day folder and its __pycache__
            for parent in (path.parent, path.parent / "__pycache__"):
                shutil.rmtree(parent, ignore_errors=True)
