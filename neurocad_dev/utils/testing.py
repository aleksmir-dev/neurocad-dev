# neurocad_dev/utils/testing.py

"""HTTP client for testing a running application instance.

Replaces the old ``requests.Session``-based ``Tester`` from neurocad:

* no module-level ``print`` and no hardcoded ``test/.env`` loading —
  the caller configures the client explicitly;
* ``httpx`` instead of ``requests`` (already a normal FastAPI test
  dependency, sync and async flavours);
* a token can be set once and is sent as ``Authorization: Bearer``.

Typical use::

    from neurocad_dev.utils.testing import Client

    client = Client("http://127.0.0.1:8000")
    client.login("/api/auth/login", username="admin", password="secret")
    client.get("/core/engine/admin").raise_for_status()
"""

from __future__ import annotations

from typing import Any, Mapping, MutableMapping

import httpx

__all__ = ["Client", "AuthError"]


class AuthError(RuntimeError):
    """Login did not produce an access token."""


class Client:
    """Thin wrapper around :class:`httpx.Client` with a bearer token."""

    def __init__(
        self,
        base_url: str = "http://127.0.0.1:8000",
        *,
        timeout: float = 30.0,
        token: str | None = None,
        verify: bool = True,
        **client_kwargs: Any,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.token = token
        self._client = httpx.Client(
            base_url=self.base_url,
            timeout=timeout,
            verify=verify,
            **client_kwargs,
        )

    # ---- lifecycle -------------------------------------------------

    def __enter__(self) -> Client:
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.close()

    def close(self) -> None:
        self._client.close()

    # ---- auth ------------------------------------------------------

    def set_token(self, token: str | None) -> None:
        """Set or clear the bearer token sent with every request."""
        self.token = token

    def login(
        self,
        path: str = "/api/auth/login",
        *,
        token_field: str = "access_token",
        header: str = "Authorization",
        **credentials: Any,
    ) -> str:
        """POST ``credentials`` as JSON and remember the returned token.

        Accepts a JSON body ``{token_field: "..."}`` or a token in the
        ``header`` response header. Raises :class:`AuthError` otherwise.
        """
        response = self._client.post(path, json=credentials)
        response.raise_for_status()

        token = None
        try:
            payload = response.json()
        except ValueError:
            payload = {}
        if isinstance(payload, MutableMapping):
            token = payload.get(token_field)
        token = token or response.headers.get(header)

        if not token:
            raise AuthError(
                f"no '{token_field}' in JSON body and no '{header}' header "
                f"from {path}"
            )
        self.token = token
        return token

    # ---- requests --------------------------------------------------

    def request(
        self,
        method: str,
        path: str,
        *,
        json: Any = None,
        data: Any = None,
        params: Mapping[str, Any] | None = None,
        headers: Mapping[str, str] | None = None,
        **kwargs: Any,
    ) -> httpx.Response:
        merged_headers: dict[str, str] = dict(headers or {})
        if self.token:
            merged_headers.setdefault("Authorization", f"Bearer {self.token}")
        return self._client.request(
            method,
            path,
            json=json,
            data=data,
            params=params,
            headers=merged_headers,
            **kwargs,
        )

    def get(self, path: str, **kwargs: Any) -> httpx.Response:
        return self.request("GET", path, **kwargs)

    def post(self, path: str, **kwargs: Any) -> httpx.Response:
        return self.request("POST", path, **kwargs)

    def put(self, path: str, **kwargs: Any) -> httpx.Response:
        return self.request("PUT", path, **kwargs)

    def patch(self, path: str, **kwargs: Any) -> httpx.Response:
        return self.request("PATCH", path, **kwargs)

    def delete(self, path: str, **kwargs: Any) -> httpx.Response:
        return self.request("DELETE", path, **kwargs)
