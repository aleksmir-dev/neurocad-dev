# neurocad_dev/utils/llm.py

"""Upstream LLM access for the platform and its modules (DeepSeek by default).

The key and the model are *settings*, not constants: an administrator enters
them once in the UI ("Настройки → ИИ") and they live encrypted in the database;
``.env`` is only the initial value. Every caller resolves them the same way::

    from neurocad_dev.utils.llm import resolve_llm, upstream_headers

    llm = await resolve_llm(manager.settings, session)
    if not llm.configured:
        return ...                      # tell the user to set the key
    client = httpx.AsyncClient(timeout=...)
    request = client.build_request(
        "POST", llm.anthropic("messages"), headers=upstream_headers(llm), json=body
    )
    upstream = await client.send(request, stream=True)   # SSE, not buffered

Why a proxy lives in the module, not here: the *transport* (which upstream path,
which headers, streaming) belongs to whoever talks to the model. This module
only answers "with what key, which model, which base" and builds the outgoing
request headers, so a module never re-implements the credential lookup.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.settings_store import SettingsStore

if TYPE_CHECKING:  # pragma: no cover - typing only
    from neurocad_dev.back.settings import AuthSettings

__all__ = [
    "DEFAULT_BASE_URL",
    "DEFAULT_MODEL",
    "MODELS",
    "UPSTREAM_USER_AGENT",
    "ResolvedLlm",
    "resolve_llm",
    "resolve_llm_for",
    "upstream_headers",
]

DEFAULT_BASE_URL = "https://api.deepseek.com"
DEFAULT_MODEL = "deepseek-flash"

#: What the UI may offer in a model picker (ids DeepSeek accepts).
MODELS: tuple[dict[str, str], ...] = (
    {"id": "deepseek-flash", "title": "DeepSeek Chat"},
    {"id": "deepseek-reasoner", "title": "DeepSeek Reasoner"},
)

# CloudFront in front of api.deepseek.com answers 401 to bare httpx/curl user
# agents — every request we make upstream sends this one.
UPSTREAM_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)


@dataclass(frozen=True, slots=True)
class ResolvedLlm:
    """The effective LLM configuration: database override, else ``.env``, else default."""

    api_key: str
    model: str
    base_url: str

    @property
    def configured(self) -> bool:
        return bool(self.api_key)

    def anthropic(self, path: str) -> str:
        """Full URL for an Anthropic-compatible path, e.g. ``messages`` → ``…/anthropic/v1/messages``."""
        clean = path.strip("/")
        if not clean.startswith("v1/"):
            clean = f"v1/{clean}"
        return f"{self.base_url.rstrip('/')}/anthropic/{clean}"

    def openai(self, path: str) -> str:
        """Full URL for the OpenAI-compatible surface (``/v1/chat/completions``)."""
        return f"{self.base_url.rstrip('/')}/{path.lstrip('/')}"

    def describe(self) -> dict[str, Any]:
        """Safe for logs and the UI: never includes the key."""
        return {
            "configured": self.configured,
            "model": self.model,
            "base_url": self.base_url,
        }


def upstream_headers(llm: ResolvedLlm, *, beta: str | None = None, accept: str = "text/event-stream") -> dict[str, str]:
    """Headers for a request to the upstream model (mirrors the chat proxy)."""
    headers = {
        "Authorization": f"Bearer {llm.api_key}",
        "x-api-key": llm.api_key,
        "Content-Type": "application/json",
        "Accept": accept,
        "Accept-Encoding": "identity",
        "User-Agent": UPSTREAM_USER_AGENT,
        "anthropic-version": "2023-06-01",
    }
    if beta:
        headers["anthropic-beta"] = beta
    return headers


async def resolve_llm(settings: "AuthSettings", session: AsyncSession, user_id: int = 0) -> ResolvedLlm:
    """Effective configuration: DB overrides win over ``.env`` (see ``SettingsStore``).

    ``user_id`` — для контракта ``llm``: модуль (напр. «LLM») может вернуть
    **свои** ключ/модель пользователя, когда ``user_id > 0``; 0 — системные
    (ключ админа/настройки «ИИ»). Реализация по умолчанию ``user_id`` игнорирует.
    """
    store = SettingsStore(session, settings)
    return ResolvedLlm(
        api_key=str(await store.get("llm.api_key") or "").strip(),
        model=str(await store.get("llm.model") or DEFAULT_MODEL).strip() or DEFAULT_MODEL,
        base_url=str(await store.get("llm.base_url") or DEFAULT_BASE_URL).strip().rstrip("/")
        or DEFAULT_BASE_URL,
    )


async def resolve_llm_for(manager: Any, session: AsyncSession, user_id: int = 0) -> ResolvedLlm:
    """Контрактная реализация LLM для модулей: ``manager`` может быть
    заменён модулем (contracts.register("llm", ...)).

    ``user_id`` (0 — системный ключ) передаётся реализации контракта, чтобы
    модуль мог подставить ключ/модель конкретного пользователя.
    """
    from neurocad_dev.core import contracts

    if contracts.has("llm"):
        return await contracts.resolve("llm", manager, session, user_id=user_id)
    return await resolve_llm(manager.settings, session, user_id=user_id)
