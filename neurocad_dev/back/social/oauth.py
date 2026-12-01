# neurocad_dev/back/social/oauth.py

"""Generic OAuth 2.0 / OIDC client used by every social provider.

One code path: build the authorize URL, exchange the code for a token, fetch
the profile, normalise it. Provider differences are data (see ``providers``).

No third-party OAuth library is pulled in: the flows are small, auditable and
use ``httpx``, which is already a dependency.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import secrets
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt as pyjwt

from neurocad_dev.back.errors import AuthError
from neurocad_dev.back.social.providers import AuthHeader, ProviderSpec, SocialProvider

__all__ = ["OAuthClient", "OAuthError", "PendingAuth"]

logger = logging.getLogger("neurocad_dev.social")

_TIMEOUT = httpx.Timeout(12.0)


class OAuthError(AuthError):
    code = "oauth_failed"
    status_code = 400


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


class PendingAuth:
    """Values that must survive the round trip to the provider."""

    __slots__ = ("code_verifier", "nonce", "state")

    def __init__(self, state: str, code_verifier: str | None, nonce: str | None) -> None:
        self.state = state
        self.code_verifier = code_verifier
        self.nonce = nonce


class OAuthClient:
    """Per-provider client; cheap to build, keeps no state between calls."""

    def __init__(self, provider: SocialProvider, *, redirect_uri: str) -> None:
        self.provider = provider
        self.spec: ProviderSpec = provider.spec
        self.redirect_uri = redirect_uri

    # ---- step 1: the URL the browser goes to ---------------------------

    def start(self) -> tuple[str, PendingAuth]:
        state = secrets.token_urlsafe(32)
        verifier = _b64url(secrets.token_bytes(48)) if self.spec.pkce else None
        nonce = secrets.token_urlsafe(24) if self.spec.uses_nonce else None

        params: dict[str, str] = {
            "response_type": "code",
            "client_id": self.provider.client_id,
            "redirect_uri": self.redirect_uri,
            "state": state,
        }
        if self.provider.scope:
            params["scope"] = self.provider.scope
        if verifier:
            params["code_challenge"] = _b64url(hashlib.sha256(verifier.encode("ascii")).digest())
            params["code_challenge_method"] = "S256"
        if nonce:
            params["nonce"] = nonce
        params.update(self.spec.extra_authorize)

        url = f"{self.provider.authorize_url}?{urlencode(params)}"
        logger.debug("oauth start %s", self.spec.name)
        return url, PendingAuth(state, verifier, nonce)

    # ---- step 2: code -> access token ---------------------------------

    async def exchange(
        self,
        code: str,
        *,
        code_verifier: str | None = None,
        device_id: str | None = None,
        nonce: str | None = None,
    ) -> str:
        data = {
            "grant_type": "authorization_code",
            "code": code,
            "client_id": self.provider.client_id,
            "client_secret": self.provider.client_secret,
            "redirect_uri": self.redirect_uri,
        }
        if code_verifier:
            data["code_verifier"] = code_verifier
        if device_id and self.spec.needs_device_id:
            data["device_id"] = device_id

        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            response = await client.post(
                self.provider.token_url,
                data=data,
                headers={"accept": "application/json"},
            )
        payload = _json_or_raise(response)
        token = payload.get("access_token")
        if not token:
            raise OAuthError("Провайдер не вернул access_token")

        id_token = payload.get("id_token")
        if id_token and nonce:
            claims = _decode_jwt_payload(str(id_token))
            if claims.get("nonce") != nonce:
                raise OAuthError("Проверка nonce не пройдена", code="oauth_nonce_mismatch")
        return str(token)

    # ---- step 3: token -> profile -------------------------------------

    async def profile(self, access_token: str) -> dict[str, Any]:
        headers: dict[str, str] = {"accept": "application/json"}
        params: dict[str, str] = {}
        if self.spec.auth_header == AuthHeader.BEARER:
            headers["authorization"] = f"Bearer {access_token}"
        elif self.spec.auth_header == AuthHeader.OIDC:
            headers["authorization"] = f"OAuth {access_token}"
        elif self.spec.auth_header == AuthHeader.VK:
            params = {"access_token": access_token, "client_id": self.provider.client_id}

        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            response = await client.get(self.provider.userinfo_url, headers=headers, params=params)

        if self.spec.profile_format == "jwt":
            # Yandex can answer with a JWT; its claims are the profile.
            text = response.text.strip()
            if response.status_code >= 400 or not text:
                raise OAuthError(f"Профиль недоступен (HTTP {response.status_code})")
            return _decode_jwt_payload(text)
        return _json_or_raise(response)

    # ---- OIDC discovery ------------------------------------------------

    async def discover(self) -> dict[str, Any]:
        """Fetch the provider's ``.well-known`` document; empty when unsupported."""
        if not self.spec.oidc_discovery:
            return {}
        try:
            async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
                response = await client.get(self.spec.oidc_discovery)
        except httpx.HTTPError as exc:
            logger.warning("OIDC discovery failed for %s: %s", self.spec.name, exc)
            return {}
        if response.status_code >= 400:
            return {}
        try:
            document = response.json()
        except (json.JSONDecodeError, ValueError):
            return {}
        return document if isinstance(document, dict) else {}


# ---- helpers ----------------------------------------------------------


def _json_or_raise(response: httpx.Response) -> dict[str, Any]:
    try:
        payload = response.json()
    except (json.JSONDecodeError, ValueError):
        raise OAuthError(f"Провайдер вернул не JSON (HTTP {response.status_code})") from None
    if not isinstance(payload, dict):
        raise OAuthError("Неожиданный ответ провайдера")
    if response.status_code >= 400 or payload.get("error"):
        message = payload.get("error_description") or payload.get("error") or f"HTTP {response.status_code}"
        raise OAuthError(f"Провайдер отказал: {message}")
    return payload


def _decode_jwt_payload(token: str) -> dict[str, Any]:
    try:
        return pyjwt.decode(token, options={"verify_signature": False, "verify_aud": False})
    except pyjwt.PyJWTError as exc:
        raise OAuthError("Не удалось прочитать токен провайдера") from exc
