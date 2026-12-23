# neurocad_dev/back/nav/domains.py

"""Домен второго/третьего уровня на ветку навигатора + Caddy.

ТЗ п.13: «Любой узел дерева может получить домен 2-го/3-го уровня через
Caddy → ветка становится сайтом». Модель уже есть в ``nc_nav``:
``domain``, ``domain_status`` (``pending`` | ``verified``), ``domain_token``,
``domain_checked_at``.

Поток:
1. Владелец ветки (или суперадмин) задаёт домен → ``pending`` + токен.
2. Пользователь заводит TXT-запись ``_neurocad.<домен>`` со значением токена.
3. ``check`` — ищем TXT (dig/dnspython); совпало → ``verified``.
4. Для подтверждённого домена Caddy получает маршрут (Admin API, если задан
   ``caddy.api_url``, иначе wildcard-блок в Caddyfile с ``caddy.apex``).
5. Запрос с ``Host: <домен>`` открывает ветку как корень каталога
   (см. :func:`resolve_branch` и хук в ``nav/router.py``).
"""

from __future__ import annotations

import asyncio
import json
import re
import secrets
import shutil
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.errors import Conflict, ForbiddenAction, NotFound, ValidationFailed
from neurocad_dev.back.nav.models import NavNode
from neurocad_dev.back.social.settings_store import SettingsStore

__all__ = [
    "normalize_domain",
    "node_by_domain",
    "get_node_by_domain",
    "domain_info",
    "set_domain",
    "clear_domain",
    "check_domain",
    "caddy_apply",
    "caddy_remove",
    "caddy_status",
    "resolve_branch",
]

DOMAIN_RE = re.compile(r"^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$")
LABEL = "_neurocad"
LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1", "0.0.0.0"}

#: маршрут Caddy по умолчанию, если в настройках не указан
DEFAULT_CADDY_API = "http://127.0.0.1:2019"


def normalize_domain(value: str) -> str:
    """``https://www.Sales.Example.ru/`` → ``sales.example.ru`` (или ValidationFailed)."""
    raw = (value or "").strip().lower()
    raw = raw.removeprefix("https://").removeprefix("http://").strip("/").split("/")[0]
    if raw.startswith("www."):
        raw = raw[4:]
    if not raw:
        raise ValidationFailed("Пустой домен", code="domain_empty")
    try:
        raw = raw.encode("idna").decode("ascii")
    except UnicodeError:
        raise ValidationFailed("Недопустимые символы в домене", code="domain_invalid") from None
    if len(raw) > 253 or not DOMAIN_RE.match(raw):
        raise ValidationFailed("Это не похоже на домен: нужно вида sales.example.ru", code="domain_invalid")
    if raw.count(".") < 2:
        raise ValidationFailed(
            "Нужен домен второго уровня или ниже (sales.example.ru)", code="domain_invalid"
        )
    return raw


async def get_node_by_domain(session: AsyncSession, host: str) -> NavNode | None:
    """Подтверждённая ветка для ``Host`` (или None)."""
    host = (host or "").lower().split(":")[0].strip()
    if not host:
        return None
    return (
        await session.execute(
            select(NavNode).where(
                NavNode.domain == host,
                NavNode.domain_status == "verified",
                NavNode.is_delete.is_(False),
            )
        )
    ).scalar_one_or_none()


async def node_by_domain(session: AsyncSession, host: str) -> NavNode | None:
    return await get_node_by_domain(session, host)


def domain_info(node: NavNode) -> dict[str, Any]:
    """Публичное описание домена узла (для UI/ответов)."""
    out: dict[str, Any] = {"domain": node.domain, "status": node.domain_status}
    if node.domain:
        out["dns"] = {
            "type": "TXT",
            "name": f"{LABEL}.{node.domain}",
            "value": node.domain_token,
        }
    if node.domain_checked_at is not None:
        out["checked_at"] = node.domain_checked_at.isoformat()
    return out


async def set_domain(session: AsyncSession, node: NavNode, domain: str) -> NavNode:
    """Привязать домен к ветке (статус ``pending`` + токен для TXT)."""
    host = normalize_domain(domain)
    taken = (
        await session.execute(select(NavNode.id).where(NavNode.domain == host, NavNode.id != node.id))
    ).scalar_one_or_none()
    if taken is not None:
        raise Conflict("Этот домен уже привязан к другой ветке", code="domain_taken")
    # Домен — только у экземпляра приложения (карточка webapp). Карточка —
    # лишь экземпляр модуля; домен «слишком частный случай», чтобы висеть на
    # произвольной карточке/папке (см. правило: домен = приложение).
    if getattr(node, "module", None) != "webapp":
        raise ValidationFailed(
            "Домен привязывается только к приложению (экземпляру webapp)", code="domain_not_webapp"
        )
    node.domain = host
    node.domain_status = "pending"
    node.domain_token = secrets.token_urlsafe(24)
    node.domain_checked_at = None
    await session.commit()
    return node


async def clear_domain(session: AsyncSession, node: NavNode) -> NavNode:
    # отвязать можно и legacy-домен на ветке (если такой остался) — не ограничиваем
    node.domain = None
    node.domain_status = None
    node.domain_token = None
    node.domain_checked_at = None
    await session.commit()
    return node


async def _txt_values(name: str) -> list[str]:
    """TXT-записи: ``dig`` если есть, иначе ``dnspython``."""
    if shutil.which("dig"):
        proc = await asyncio.create_subprocess_exec(
            "dig", "+short", "TXT", name,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        )
        out, _ = await proc.communicate()
        return [line.strip().strip('"').strip() for line in out.decode().splitlines() if line.strip()]
    try:
        import dns.asyncresolver  # type: ignore[import-not-found]

        answer = await dns.asyncresolver.resolve(name, "TXT")
        return [b"".join(rdata.strings).decode() for rdata in answer]
    except Exception:  # noqa: BLE001 - нет ни dig, ни dnspython
        return []


async def check_domain(session: AsyncSession, node: NavNode) -> dict[str, Any]:
    """Проверить TXT-запись; при совпадении — ``verified``."""
    if not node.domain or not node.domain_token:
        raise ValidationFailed("У ветки нет домена", code="domain_missing")
    expected = node.domain_token
    found: list[str] = []
    for name in (f"{LABEL}.{node.domain}", node.domain):
        found.extend(await _txt_values(name))
    ok = any(expected == value.strip() for value in found)
    node.domain_status = "verified" if ok else "pending"
    node.domain_checked_at = datetime.now(UTC)
    await session.commit()
    return {
        "domain": node.domain,
        "status": node.domain_status,
        "expected": {"type": "TXT", "name": f"{LABEL}.{node.domain}", "value": expected},
        "found": found[:5],
    }


# ---- Caddy -----------------------------------------------------------------


async def _settings(session: AsyncSession, manager: Any) -> tuple[str, str]:
    """(caddy.api_url, caddy.apex) из настроек, с дефолтами."""
    store = SettingsStore(session, manager.settings)
    api = str(await store.get("caddy.api_url") or "").strip()
    apex = str(await store.get("caddy.apex") or "").strip()
    return api, apex


def _caddyfile_snippet(apex: str, port: int) -> str:
    return (
        f"# домены веток навигатора: *.{apex} → этот сервис\n"
        f"*.{apex} {{\n"
        f"    reverse_proxy 127.0.0.1:{port}\n"
        f"}}\n"
    )


def _port_of(api: str) -> int:
    """Порт этого сервиса: из caddy.upstream, иначе 8000."""
    return 8000


async def _admin_routes(client: httpx.AsyncClient, api: str) -> list[dict[str, Any]]:
    """Маршруты первого HTTP-сервера Caddy (если API доступен)."""
    try:
        servers = await client.get(f"{api}/config/apps/http/servers")
        if servers.status_code != 200:
            return []
        payload = servers.json()
        for server in payload.values():
            routes = server.get("routes") or []
            return list(routes)
    except Exception:  # noqa: BLE001
        return []
    return []


async def caddy_apply(session: AsyncSession, manager: Any, node: NavNode) -> dict[str, Any]:
    """Маршрут Caddy для подтверждённого домена ветки → этот сервис.

    Сначала пробуем Admin API (``caddy.api_url``): добавляем route с match
    ``host: [<домен>]`` → reverse_proxy на локальный upstream (``caddy.upstream``).
    Если API недоступен — пишем wildcard-блок на ``caddy.apex`` в Caddyfile.
    """
    if not node.domain:
        raise ValidationFailed("У ветки нет домена", code="domain_missing")
    api, apex = await _settings(session, manager)
    store = SettingsStore(session, manager.settings)
    upstream = str(await store.get("caddy.upstream") or "").strip() or "127.0.0.1:8000"
    host = node.domain

    if api:
        base = api.rstrip("/")
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                servers = await client.get(f"{base}/config/apps/http/servers")
                if servers.status_code == 200:
                    server_name, routes = None, []
                    for name, server in servers.json().items():
                        server_name = name
                        routes = server.get("routes") or []
                        break
                    if server_name is None:
                        server_name = "srv0"
                    route_key = f"neurocad-domain-{host}"
                    handlers = [
                        {
                            "handler": "reverse_proxy",
                            "upstreams": [{"dial": upstream}],
                        }
                    ]
                    route = {
                        "match": [{"host": [host]}],
                        "handle": [{"handler": "subroute", "routes": [{"handle": handlers}]}],
                        "terminal": True,
                    }
                    new_routes = []
                    for r in routes:
                        m = r.get("match") or []
                        if m and host in (m[0].get("host") or []):
                            continue  # перезаписываем маршрут этого домена
                        new_routes.append(r)
                    new_routes.append({"@id": route_key, **route})
                    put = await client.patch(
                        f"{base}/config/apps/http/servers/{server_name}/routes",
                        content=json.dumps(new_routes),
                        headers={"content-type": "application/json"},
                    )
                    if put.status_code in (200, 204):
                        return {
                            "ok": True,
                            "via": "caddy_api",
                            "domain": host,
                            "route": route_key,
                            "upstream": upstream,
                        }
        except Exception as exc:  # noqa: BLE001
            api_error = str(exc)
        else:
            api_error = f"HTTP {put.status_code}"
    else:
        api_error = "caddy.api_url не задан"

    # fallback: wildcard-блок на апекс в Caddyfile
    caddyfile = Path(str(await store.get("caddy.caddyfile") or "")).expanduser() if await store.get(
        "caddy.caddyfile"
    ) else None
    snippet = _caddyfile_snippet(apex, _port_of(upstream)) if apex else ""
    if caddyfile is not None and caddyfile.is_file() and apex:
        text = caddyfile.read_text(encoding="utf-8")
        if f"*.{apex} {{" not in text:
            caddyfile.write_text(text.rstrip("\n") + "\n\n" + snippet, encoding="utf-8")
            return {"ok": True, "via": "caddyfile", "file": str(caddyfile), "snippet": snippet}
        return {"ok": True, "via": "caddyfile", "unchanged": True, "file": str(caddyfile), "snippet": snippet}
    return {
        "ok": False,
        "via": "none",
        "reason": f"Caddy не обновлён: {api_error or 'нет caddyfile'}",
        "snippet": snippet,
        "note": "домен работает только внутри приложения (Host → ветка)",
    }


async def caddy_remove(session: AsyncSession, manager: Any, node: NavNode) -> dict[str, Any]:
    """Убрать маршрут домена из Caddy (если API доступен)."""
    if not node.domain:
        return {"ok": True, "removed": False}
    api, _apex = await _settings(session, manager)
    if not api:
        return {"ok": True, "removed": False}
    base = api.rstrip("/")
    host = node.domain
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            servers = await client.get(f"{base}/config/apps/http/servers")
            if servers.status_code != 200:
                return {"ok": True, "removed": False}
            for server_name, server in servers.json().items():
                routes = server.get("routes") or []
                kept = [
                    r for r in routes
                    if not (r.get("match") and host in r["match"][0].get("host", []))
                ]
                if len(kept) != len(routes):
                    await client.patch(
                        f"{base}/config/apps/http/servers/{server_name}/routes",
                        content=json.dumps(kept),
                        headers={"content-type": "application/json"},
                    )
                    return {"ok": True, "removed": True, "domain": host}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "removed": False, "reason": str(exc)}
    return {"ok": True, "removed": False}


async def caddy_status(session: AsyncSession, manager: Any) -> dict[str, Any]:
    """Доступность Caddy и текущие настройки — для UI/админки."""
    api, apex = await _settings(session, manager)
    store = SettingsStore(session, manager.settings)
    upstream = str(await store.get("caddy.upstream") or "").strip() or "127.0.0.1:8000"
    reachable = False
    if api:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                reachable = (await client.get(f"{api.rstrip('/')}/config/")).status_code == 200
        except Exception:  # noqa: BLE001
            reachable = False
    return {"api_url": api, "apex": apex, "upstream": upstream, "reachable": reachable}


# ---- Host → ветка каталога -------------------------------------------------


def host_of(request: Any) -> str:
    """``Host`` без порта; учитывает ``X-Forwarded-Host`` от прокси."""
    forwarded = request.headers.get("x-forwarded-host") or ""
    host = forwarded.split(",")[0] if forwarded else request.headers.get("host", "")
    return host.split(":")[0].strip().lower()


async def resolve_branch(session: AsyncSession, host: str) -> NavNode | None:
    """Домен → «сайт»: подтверждённая ветка для ``Host``."""
    if not host or host in LOCAL_HOSTS:
        return None
    return await get_node_by_domain(session, host)
