"""Captcha: math (built-in) and external providers (Yandex SmartCaptcha, Cloudflare Turnstile).

Only the *server* side lives here; the widget is rendered by the UI.

Math: a fresh question is stored in the DB, the answer hashed with SHA-256 and
the challenge is single-use with a TTL.
"""

from __future__ import annotations

import hashlib
import random
import secrets
from datetime import timedelta

import httpx
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from neurocad_dev.back.errors import CaptchaFailed
from neurocad_dev.back.auth.models import CaptchaChallenge
from neurocad_dev.back.auth.utils import as_utc, utcnow
from neurocad_dev.back.settings import AuthSettings

__all__ = ["CaptchaService", "captcha_public_config"]

_TIMEOUT = httpx.Timeout(8.0)


def captcha_public_config(settings: AuthSettings) -> dict[str, object]:
    kind = settings.captcha
    site_key = ""
    if kind == "yandex":
        site_key = settings.yandex_site_key
    elif kind == "cloudflare":
        site_key = settings.turnstile_site_key
    return {"kind": kind, "site_key": site_key or None}


class CaptchaService:
    def __init__(self, settings: AuthSettings) -> None:
        self.settings = settings

    @property
    def kind(self) -> str:
        return self.settings.captcha

    @property
    def enabled(self) -> bool:
        return self.kind != "none"

    # ---- challenge ---------------------------------------------------

    async def new_challenge(self, session: AsyncSession) -> dict[str, object]:
        if self.kind != "math":
            cfg = captcha_public_config(self.settings)
            return {"id": "", "kind": cfg["kind"], "question": None, "site_key": cfg["site_key"]}

        a, b = random.randint(2, 19), random.randint(2, 19)
        op = random.choice(("+", "-", "×"))
        if op == "+":
            answer, question = a + b, f"{a} + {b}"
        elif op == "-":
            a, b = max(a, b), min(a, b)
            answer, question = a - b, f"{a} − {b}"
        else:
            a, b = random.randint(2, 9), random.randint(2, 9)
            answer, question = a * b, f"{a} × {b}"

        challenge_id = secrets.token_urlsafe(16)
        now = utcnow()
        session.add(
            CaptchaChallenge(
                id=challenge_id,
                answer_hash=hashlib.sha256(str(answer).encode()).hexdigest(),
                created_at=now,
                expires_at=now + timedelta(seconds=self.settings.captcha_math_ttl),
            )
        )
        # opportunistic cleanup of the old challenges
        await session.execute(delete(CaptchaChallenge).where(CaptchaChallenge.expires_at < now - timedelta(hours=1)))
        await session.commit()
        return {"id": challenge_id, "kind": "math", "question": f"{question} = ?", "site_key": None}

    # ---- verification ------------------------------------------------

    async def verify(
        self,
        session: AsyncSession,
        *,
        captcha_id: str | None,
        captcha_answer: str | None,
        captcha_token: str | None,
        ip: str | None,
    ) -> None:
        if not self.enabled:
            return
        if self.kind == "math":
            await self._verify_math(session, captcha_id, captcha_answer)
            return
        if not captcha_token:
            raise CaptchaFailed("Пройдите проверку «я не робот»")
        if self.kind == "yandex":
            await self._verify_yandex(captcha_token, ip)
        elif self.kind == "cloudflare":
            await self._verify_turnstile(captcha_token, ip)

    async def _verify_math(self, session: AsyncSession, captcha_id: str | None, answer: str | None) -> None:
        if not captcha_id or answer is None:
            raise CaptchaFailed("Ответьте на пример")
        row = await session.get(CaptchaChallenge, captcha_id)
        if row is None or row.solved_at is not None:
            raise CaptchaFailed("Проверка устарела — обновите пример")
        if as_utc(row.expires_at) < utcnow():
            raise CaptchaFailed("Проверка истекла — обновите пример")
        digest = hashlib.sha256(answer.strip().encode()).hexdigest()
        if not secrets.compare_digest(digest, row.answer_hash):
            row.solved_at = utcnow()
            await session.commit()
            raise CaptchaFailed("Неверный ответ на пример")
        row.solved_at = utcnow()
        await session.commit()

    async def _verify_yandex(self, token: str, ip: str | None) -> None:
        if not self.settings.yandex_server_key:
            raise CaptchaFailed("Капча не настроена на сервере")
        data = {"secret": self.settings.yandex_server_key, "token": token}
        if ip:
            data["ip"] = ip
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post("https://smartcaptcha.yandexcloud.net/validate", data=data)
        ok = resp.status_code == 200 and resp.json().get("status") == "ok"
        if not ok:
            raise CaptchaFailed("Проверка «я не робот» не пройдена")

    async def _verify_turnstile(self, token: str, ip: str | None) -> None:
        if not self.settings.turnstile_secret_key:
            raise CaptchaFailed("Капча не настроена на сервере")
        data = {"secret": self.settings.turnstile_secret_key, "response": token}
        if ip:
            data["remoteip"] = ip
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(
                "https://challenges.cloudflare.com/turnstile/v0/siteverify", data=data
            )
        ok = resp.status_code == 200 and resp.json().get("success") is True
        if not ok:
            raise CaptchaFailed("Проверка «я не робот» не пройдена")
