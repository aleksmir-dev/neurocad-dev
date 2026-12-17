# neurocad_dev/registry.py

"""Единый реестр имён модулей neurocad-dev (GitHub).

Модуль — папка ``app/core/<name>/`` с ``module.py``; имя глобально уникально
(оно же ``nc_modules.name`` и префикс URL). Реестр — публичный репозиторий
``neurocad-dev/neurocad-modules-registry``: запись = файл ``modules/<name>.json``.

    neurocad-dev module check orders

* свободно → можно создать модуль и открыть PR с ``modules/orders.json``;
* занято  → печатает владельца/версию/описание и подсказывает личное имя
            ``<author>_<name>`` (личные имена резервируются без ревью).

Сеть необязательна: если GitHub недоступен, проверка локальная (папка в
``app/core``). Реестр можно переопределить переменной
``NEUROCAD_MODULES_REGISTRY`` (``owner/repo``).
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

__all__ = [
    "REGISTRY_REPO",
    "NAME_RE",
    "normalize_name",
    "local_collision",
    "check_registry",
    "check_module_name",
    "list_registry",
]

#: репозиторий-реестр имён (``owner/repo``)
REGISTRY_REPO = "neurocad-dev/neurocad-modules-registry"
#: допустимое глобальное имя модуля (как имя папки и префикс URL)
NAME_RE = re.compile(r"^[a-z][a-z0-9_]{2,30}$")
#: короткое имя (до 8 символов включительно) — только после ревью владельца реестра
SHORT_NAME_MAX = 8


def registry_repo() -> str:
    return (os.getenv("NEUROCAD_MODULES_REGISTRY") or REGISTRY_REPO).strip()


def normalize_name(value: str) -> str:
    return (value or "").strip().lower().replace("-", "_")


def local_collision(name: str, project_root: str | Path | None = None) -> bool:
    """Занято ли имя папкой ``app/core/<name>`` в проекте."""
    root = Path(project_root or Path.cwd())
    return (root / "app" / "core" / name).is_dir()


def check_registry(name: str, *, timeout: float = 6.0, token: str | None = None) -> dict[str, Any]:
    """Спросить реестр: ``{name, taken, record?, registry, error?}``."""
    repo = registry_repo()
    url = f"https://api.github.com/repos/{repo}/contents/modules/{name}.json"
    headers = {"Accept": "application/vnd.github+json"}
    token = token or os.getenv("GITHUB_TOKEN") or ""
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        import httpx

        with httpx.Client(timeout=timeout) as client:
            res = client.get(url, headers=headers)
        if res.status_code == 404:
            return {"name": name, "taken": False, "registry": repo}
        if res.status_code == 200:
            payload = res.json()
            import base64

            content = base64.b64decode(payload.get("content") or "").decode("utf-8")
            record = json.loads(content)
            return {"name": name, "taken": True, "record": record, "registry": repo}
        return {
            "name": name,
            "taken": None,
            "registry": repo,
            "error": f"GitHub API: HTTP {res.status_code}",
        }
    except Exception as exc:  # noqa: BLE001 - нет сети — проверка локальная
        return {"name": name, "taken": None, "registry": repo, "error": str(exc)}


def list_registry(*, timeout: float = 8.0, token: str | None = None) -> dict[str, Any]:
    """Все записи реестра: ``{registry, items: [record...], error?}``."""
    repo = registry_repo()
    url = f"https://api.github.com/repos/{repo}/contents/modules"
    headers = {"Accept": "application/vnd.github+json"}
    token = token or os.getenv("GITHUB_TOKEN") or ""
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        import base64

        import httpx

        with httpx.Client(timeout=timeout) as client:
            res = client.get(url, headers=headers)
            if res.status_code != 200:
                return {"registry": repo, "items": [], "error": f"HTTP {res.status_code}"}
            items: list[dict[str, Any]] = []
            for entry in res.json() or []:
                if not str(entry.get("name") or "").endswith(".json"):
                    continue
                url_file = entry.get("url")
                content = entry.get("content") or ""
                if not content and url_file:
                    # листинг каталога GitHub не отдаёт content — запрашиваем файл
                    one = client.get(url_file, headers=headers)
                    if one.status_code == 200:
                        content = one.json().get("content") or ""
                try:
                    text = base64.b64decode(content).decode("utf-8")
                    items.append(json.loads(text))
                except (ValueError, TypeError):
                    continue
            return {"registry": repo, "items": items}
    except Exception as exc:  # noqa: BLE001
        return {"registry": repo, "items": [], "error": str(exc)}


def check_module_name(
    name: str, *, project_root: str | Path | None = None, timeout: float = 6.0
) -> dict[str, Any]:
    """Полная проверка имени: формат → локальная папка → реестр (``taken``).
    Отдаёт также ``suggestion`` (личное имя ``<author>_<name>``) при занятости."""
    clean = normalize_name(name)
    out: dict[str, Any] = {"name": clean, "valid": bool(NAME_RE.match(clean))}
    if not out["valid"]:
        out["taken"] = None
        out["error"] = "имя: ^[a-z][a-z0-9_]{2,30}$ (латиница, нижний регистр, цифры, _)"
        return out
    out["local"] = local_collision(clean, project_root)
    out["short"] = len(clean) <= SHORT_NAME_MAX
    reg = check_registry(clean, timeout=timeout)
    out.update({"taken": reg.get("taken"), "record": reg.get("record"), "registry": reg.get("registry")})
    if reg.get("error"):
        out["error"] = reg["error"]
    if out["taken"] or out["local"] or out.get("short"):
        author = normalize_name(os.getenv("USER") or os.getenv("USERNAME") or "user")
        candidate = f"{author}_{clean}"[:31]
        out["suggestion"] = candidate if NAME_RE.match(candidate) else f"my_{clean}"[:31]
    out["reviewed"] = bool((reg.get("record") or {}).get("reviewed")) if reg.get("record") else False
    # занято/короткое: короткое имя (<= 8) без ревью не выдаётся — нужен префикс автора или ревью
    if out["taken"]:
        out["reason"] = "occupied"
    elif out["local"]:
        out["reason"] = "local"
    elif out.get("short"):
        out["reason"] = "short_needs_review"
    else:
        out["reason"] = "free"
    return out
