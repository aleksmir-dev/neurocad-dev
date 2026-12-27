# neurocad_dev/back/auth/router.py

"""/auth — public authentication endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.auth.models import User
from neurocad_dev.back.auth.providers import get_registry
from neurocad_dev.back.auth.service import AuthService
from neurocad_dev.back.auth.utils import client_ip, session_id_from_token
from neurocad_dev.back.captcha.service import captcha_public_config
from neurocad_dev.back.errors import NotFound
from neurocad_dev.back.manager import AuthManager
from neurocad_dev.back.nav.service import Viewer
from neurocad_dev.back.schemas import (
    CaptchaChallengeOut,
    ChangePasswordIn,
    EmailOnlyIn,
    ForgotPasswordIn,
    LoginIn,
    ProviderLoginIn,
    PublicConfig,
    AuthMethodOut,
    RegisterIn,
    RegisterOut,
    ResetPasswordIn,
    SimpleOk,
    VerifyEmailIn,
)
from neurocad_dev.back.settings import AuthSettings
from neurocad_dev.back.settings_store import SettingsStore
from neurocad_dev.back.users.repository import user_public

__all__ = ["build_router"]


def build_router(manager: AuthManager) -> APIRouter:
    settings: AuthSettings = manager.settings
    router = APIRouter(prefix="/api/auth", tags=["auth"])


    async def svc(session: AsyncSession, request: Request | None = None) -> AuthService:
        nav_id = await manager.request_nav_id(session, request) if request is not None else 0
        return manager.auth_service(session, nav_id)

    def current_sid(request: Request) -> str | None:
        return session_id_from_token(manager.token_from_request(request), settings.secret_key)

    # ---- config / captcha -------------------------------------------

    @router.get("/config", response_model=PublicConfig)
    async def config(
        request: Request,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> PublicConfig:
        """What the login/register pages may show.

        Values come from the database when an administrator saved them there,
        otherwise from ``.env`` — see ``SettingsStore``.
        """
        store = SettingsStore(session, settings)
        cap = await captcha_public_config(store)
        smtp = await store.smtp()
        viewer = Viewer(await manager.resolve_user(session, request))
        # модули для диалога «Добавить» в навигаторе: пользователь создаёт
        # карточки в своей личной папке — список всех модулей (пока он вошёл)
        modules = await manager.nav_service(session).creatable_modules(viewer)
        return PublicConfig(
            app_title=str(await store.get("app.title") or "neurocad-dev"),
            env=settings.env,
            registration_enabled=bool(await store.get("auth.registration_enabled")),
            email_verification_required=bool(await store.get("auth.email_verification")) and smtp.configured,
            password_reset_enabled=bool(await store.get("auth.password_reset_enabled")) and smtp.configured,
            captcha=str(cap["kind"]),
            captcha_site_key=cap["site_key"],
            smtp_configured=smtp.configured,
            modules=modules,
            ui_entries=[
                {"name": name, "url": f"/ui/{name}.js"} for name in sorted(manager.ui_entries)
            ],
            legal={
                doc: str(await store.get(f"legal.{doc}") or "")
                for doc in ("privacy", "terms", "rules", "contacts")
            },
            providers=[AuthMethodOut(**p.describe()) for p in await get_registry().enabled_async(session)],
            chat_guest_enabled=bool(await store.get("chat.guest_chat")),
        )

    @router.get("/captcha", response_model=CaptchaChallengeOut)
    async def captcha(session: AsyncSession = Depends(manager.get_session)) -> CaptchaChallengeOut:
        return CaptchaChallengeOut(**await manager.captcha.new_challenge(session))

    # ---- session ------------------------------------------------------

    @router.post("/login")
    async def login(payload: LoginIn, request: Request, response: Response, session: AsyncSession = Depends(manager.get_session)) -> dict[str, Any]:
        info = await (await svc(session, request)).login(
            payload.identifier,
            payload.password,
            remember=payload.remember,
            user_agent=request.headers.get("user-agent"),
            ip=client_ip(request),
            captcha_id=payload.captcha_id,
            captcha_answer=payload.captcha_answer,
            captcha_token=payload.captcha_token,
        )
        manager.set_session_cookie(response, info.token, info.max_age)
        return user_public(info.user)

    @router.post("/providers/{name}/login")
    async def provider_login(
        name: str,
        payload: ProviderLoginIn,
        request: Request,
        response: Response,
        session: AsyncSession = Depends(manager.get_session),  # noqa: B008
    ) -> dict[str, Any]:
        """Sign in through a custom method registered by a project module."""
        provider = get_registry().get(name)
        if provider is None or not await provider.enabled_in(session):
            raise NotFound("Этот способ входа не подключён", code="provider_not_found")
        info = await (await svc(session, request)).login_with_provider(
            provider,
            payload.payload,
            remember=payload.remember,
            user_agent=request.headers.get("user-agent"),
            ip=client_ip(request),
        )
        manager.set_session_cookie(response, info.token, info.max_age)
        return user_public(info.user)

    @router.post("/logout", response_model=SimpleOk)
    async def logout(request: Request, response: Response, session: AsyncSession = Depends(manager.get_session)) -> SimpleOk:
        await (await svc(session, request)).logout(current_sid(request))
        manager.clear_session_cookie(response)
        return SimpleOk(message="Вы вышли из системы")

    @router.get("/me")
    async def me(user: User = Depends(manager.current_user())) -> dict[str, Any]:
        return user_public(user)

    # ---- registration / verification ---------------------------------

    @router.post("/register", response_model=RegisterOut)
    async def register(payload: RegisterIn, request: Request, session: AsyncSession = Depends(manager.get_session)) -> RegisterOut:
        user, mail = await (await svc(session, request)).register(
            email=payload.email,
            username=payload.username,
            password=payload.password,
            display_name=payload.display_name,
            captcha_id=payload.captcha_id,
            captcha_answer=payload.captcha_answer,
            captcha_token=payload.captcha_token,
            ip=client_ip(request),
        )
        if mail is None:
            return RegisterOut(message="Аккаунт создан — можно войти.", email_sent=False)
        if mail.delivered:
            return RegisterOut(
                message=f"Аккаунт создан. Письмо с подтверждением отправлено на {user.email}.",
                email_sent=True,
            )
        return RegisterOut(
            message=(
                "Аккаунт создан, но письмо не отправлено (SMTP не настроен). "
                "Попросите администратора подтвердить вашу учётную запись."
            ),
            email_sent=False,
        )

    @router.post("/resend-verification", response_model=SimpleOk)
    async def resend_verification(payload: EmailOnlyIn, request: Request, session: AsyncSession = Depends(manager.get_session)) -> SimpleOk:
        await (await svc(session, request)).resend_verification(payload.email, ip=client_ip(request))
        return SimpleOk(message="Если аккаунт существует и не подтверждён, письмо отправлено.")

    @router.post("/verify-email")
    async def verify_email(payload: VerifyEmailIn, request: Request, session: AsyncSession = Depends(manager.get_session)) -> dict[str, Any]:
        return user_public(await (await svc(session, request)).verify_email(payload.token))

    # ---- passwords ----------------------------------------------------

    @router.post("/password/forgot", response_model=SimpleOk)
    async def forgot(payload: ForgotPasswordIn, request: Request, session: AsyncSession = Depends(manager.get_session)) -> SimpleOk:
        await (await svc(session, request)).request_password_reset(
            payload.email,
            ip=client_ip(request),
            captcha_id=payload.captcha_id,
            captcha_answer=payload.captcha_answer,
            captcha_token=payload.captcha_token,
        )
        return SimpleOk(
            message="Если аккаунт с таким email существует, мы отправили ссылку для сброса пароля."
        )

    @router.post("/password/reset", response_model=SimpleOk)
    async def reset(payload: ResetPasswordIn, request: Request, session: AsyncSession = Depends(manager.get_session)) -> SimpleOk:
        await (await svc(session, request)).reset_password(payload.token, payload.password)
        return SimpleOk(message="Пароль обновлён. Войдите с новым паролем.")

    @router.post("/password/change", response_model=SimpleOk)
    async def change(
        payload: ChangePasswordIn, request: Request, user: User = Depends(manager.current_user()), session: AsyncSession = Depends(manager.get_session)
    ) -> SimpleOk:
        await (await svc(session, request)).change_password(
            user, payload.current_password, payload.new_password, keep_sid=current_sid(request)
        )
        return SimpleOk(message="Пароль изменён")

    return router
