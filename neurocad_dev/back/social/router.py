# neurocad_dev/back/social/router.py

"""Social sign-in endpoints.

    GET  /auth/social/providers          what the UI may show (enabled + configured)
    GET  /auth/social/{provider}/start   redirect to the provider
    GET  /auth/social/{provider}/callback the provider redirects back here
    POST /auth/social/max/token          MAX mini app: signed initData -> session

Disabled providers are indistinguishable from unknown ones (404): when an
administrator has not switched a provider on, users never see or reach it.
"""

from __future__ import annotations

import logging
from typing import Any
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.utils import safe_next
from neurocad_dev.back.errors import AuthError, NotFound
from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.schemas import MaxTokenIn, SocialProviderOut
from neurocad_dev.back.social.oauth import OAuthClient, OAuthError
from neurocad_dev.back.social.providers import PROVIDERS, SocialProvider
from neurocad_dev.back.social.service import SocialService
from neurocad_dev.back.social.settings_store import SettingsStore

__all__ = ["build_router"]

logger = logging.getLogger("neurocad_dev.social")

_CALLBACK_PATH = "/auth/social/{provider}/callback"


async def _public_base(request: Request, settings_store: SettingsStore) -> str:
    """``BASE_URL`` if configured (it must match the provider's settings), else the request host."""
    base = str(await settings_store.get("app.base_url") or "").rstrip("/")
    return base or str(request.base_url).rstrip("/")


async def _redirect_uri(request: Request, settings_store: SettingsStore, provider: str) -> str:
    return await _public_base(request, settings_store) + _CALLBACK_PATH.format(provider=provider)


def _front(path: str, **params: str) -> RedirectResponse:
    query = f"?{urlencode(params)}" if params else ""
    return RedirectResponse(f"{path}{query}", status_code=303)


def build_router(manager: AuthManager) -> APIRouter:
    router = APIRouter(prefix="/auth/social", tags=["auth: social"])

    def service(session: AsyncSession = Depends(manager.get_session)) -> SocialService:  # noqa: B008
        return SocialService(manager.auth_service(session), session)

    def store(session: AsyncSession = Depends(manager.get_session)) -> SettingsStore:  # noqa: B008
        return SettingsStore(session, manager.settings)

    async def active_provider(session: AsyncSession, provider: str) -> SocialProvider:
        """The provider only if it is switched on *and* has credentials."""
        spec = PROVIDERS.get(provider)
        settings_store = SettingsStore(session, manager.settings)
        configured = await settings_store.get(f"social.{provider}.enabled") if spec else False
        if spec is None or not configured:
            raise NotFound("Этот способ входа не подключён", code="provider_disabled")
        instance = await settings_store.provider(provider)
        if not instance.configured:
            raise NotFound("Этот способ входа не подключён", code="provider_disabled")
        return instance

    @router.get("/providers", response_model=list[SocialProviderOut])
    async def providers(settings_store: SettingsStore = Depends(store)) -> list[dict[str, Any]]:  # noqa: B008
        out: list[dict[str, Any]] = []
        for provider in await settings_store.enabled_providers():
            config = provider.public_config()
            if provider.name == "max":
                config["bot_username"] = await settings_store.get("social.max.client_id")
            out.append(config)
        return out

    @router.get("/{provider}/start")
    async def start(
        provider: str,
        request: Request,
        next_path: str = Query("/", max_length=512),
        svc: SocialService = Depends(service),  # noqa: B008
        settings_store: SettingsStore = Depends(store),  # noqa: B008
    ) -> RedirectResponse:
        active = await active_provider(svc.session, provider)
        if not active.spec.authorize_url:
            raise NotFound("Этот способ входа не подключён", code="provider_disabled")
        client = OAuthClient(active, redirect_uri=await _redirect_uri(request, settings_store, provider))
        url, pending = client.start()
        await svc.remember(
            active,
            state=pending.state,
            code_verifier=pending.code_verifier,
            code_challenge=None,
            nonce=pending.nonce,
            next_path=safe_next(next_path),
        )
        return RedirectResponse(url, status_code=303)

    @router.get("/{provider}/callback")
    async def callback(
        provider: str,
        request: Request,
        code: str = Query(""),
        state: str = Query(""),
        device_id: str = Query(""),
        error: str = Query(""),
        error_description: str = Query(""),
        svc: SocialService = Depends(service),  # noqa: B008
        settings_store: SettingsStore = Depends(store),  # noqa: B008
    ) -> Response:
        if error:
            logger.info("social %s cancelled: %s %s", provider, error, error_description)
            return _front("/login", social_error="Вход отменён")

        try:
            active = await active_provider(svc.session, provider)
            pending = await svc.consume_state(provider, state)
            client = OAuthClient(active, redirect_uri=await _redirect_uri(request, settings_store, provider))
            token = await client.exchange(
                code,
                code_verifier=pending.code_verifier,
                device_id=device_id or pending.device_id,
                nonce=pending.nonce,
            )
            subject, email, name = active.reader.read(await client.profile(token))
            info = await svc.sign_in(
                active,
                subject=subject,
                email=email,
                display_name=name,
                remember=True,
                user_agent=request.headers.get("user-agent"),
                ip=request.client.host if request.client else None,
            )
        except AuthError as exc:
            logger.info("social %s failed: %s (%s)", provider, exc.message, exc.code)
            return _front("/login", social_error=exc.message)

        response = _front(safe_next(pending.next_path))
        manager.set_session_cookie(response, info.token, info.max_age)
        return response

    @router.post("/max/token")
    async def max_token(
        payload: MaxTokenIn,
        request: Request,
        settings_store: SettingsStore = Depends(store),  # noqa: B008
        svc: SocialService = Depends(service),  # noqa: B008
    ) -> Response:
        if not await settings_store.get("social.max.enabled"):
            raise NotFound("Этот способ входа не подключён", code="provider_disabled")
        bot_token = str(await settings_store.get("social.max.client_secret") or "")
        if not bot_token:
            raise OAuthError("MAX не настроен: добавьте токен бота в настройках")

        info = await svc.sign_in_max(
            init_data=payload.init_data,
            bot_token=bot_token,
            remember=payload.remember,
            user_agent=request.headers.get("user-agent"),
            ip=request.client.host if request.client else None,
        )
        response = Response(status_code=204)
        manager.set_session_cookie(response, info.token, info.max_age)
        return response

    return router
