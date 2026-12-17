# neurocad_dev/back/mail/mailer.py

"""Transactional email: SMTP over ``smtplib``, run in a worker thread.

If SMTP is not configured every call is a no-op that reports
``delivered=False`` — the app stays usable (verification/reset e-mails are then
skipped and the UI says so).

Templates are plain strings rendered with ``str.format``; no template engine,
no files on disk.
"""

from __future__ import annotations

import asyncio
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

from neurocad_dev.back.settings import AuthSettings

__all__ = ["Mailer", "MailResult", "render_verification", "render_reset"]


@dataclass(slots=True)
class MailResult:
    delivered: bool
    reason: str = ""


_LAYOUT = """\
<!doctype html>
<html lang="ru"><body style="margin:0;padding:24px;background:#f7f9fb;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2733">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e4e9f0;border-radius:12px">
    <tr><td style="padding:24px 24px 8px;font-size:15px;font-weight:600">{app}</td></tr>
    <tr><td style="padding:0 24px 8px;font-size:14px;color:#6b7789">{intro}</td></tr>
    <tr><td style="padding:8px 24px 20px">
      <a href="{link}" style="display:inline-block;background:#3b6fd4;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:14px">{button}</a>
    </td></tr>
    <tr><td style="padding:0 24px 20px;font-size:12px;color:#94a0b1;line-height:1.6">
      Если кнопка не работает, скопируйте ссылку:<br><span style="color:#3b6fd4;word-break:break-all">{link}</span><br><br>
      Ссылка действует {minutes} мин. Если вы не запрашивали письмо — просто проигнорируйте его.
    </td></tr>
  </table>
</body></html>
"""


def render_verification(app: str, link: str, minutes: int) -> tuple[str, str, str]:
    subject = f"{app}: подтверждение адреса"
    text = (
        f"Подтверждение адреса в {app}\n\n"
        f"Перейдите по ссылке, чтобы активировать аккаунт:\n{link}\n\n"
        f"Ссылка действует {minutes} мин."
    )
    html = _LAYOUT.format(
        app=app, intro="Подтвердите адрес электронной почты, чтобы активировать аккаунт.",
        link=link, button="Подтвердить email", minutes=minutes,
    )
    return subject, text, html


def render_reset(app: str, link: str, minutes: int) -> tuple[str, str, str]:
    subject = f"{app}: сброс пароля"
    text = (
        f"Сброс пароля в {app}\n\n"
        f"Перейдите по ссылке, чтобы задать новый пароль:\n{link}\n\n"
        f"Ссылка действует {minutes} мин."
    )
    html = _LAYOUT.format(
        app=app, intro="Вы запросили сброс пароля. Задайте новый пароль по ссылке ниже.",
        link=link, button="Задать новый пароль", minutes=minutes,
    )
    return subject, text, html


class Mailer:
    def __init__(self, settings: AuthSettings) -> None:
        self.settings = settings
        self.smtp = settings.smtp

    @property
    def configured(self) -> bool:
        return self.smtp.configured

    async def send(
        self,
        to: str,
        subject: str,
        text: str,
        html: str | None = None,
        attachments: list[tuple[str, bytes, str]] | None = None,
    ) -> MailResult:
        """Отправить письмо. ``attachments`` — ``[(имя, байты, подтип)]`` (pdf/png)."""
        if not self.configured:
            return MailResult(False, "smtp_not_configured")
        return await asyncio.to_thread(self._send_sync, to, subject, text, html, attachments)

    def _send_sync(
        self, to: str, subject: str, text: str, html: str | None,
        attachments: list[tuple[str, bytes, str]] | None = None,
    ) -> MailResult:
        cfg = self.smtp
        message = EmailMessage()
        message["Subject"] = subject
        message["From"] = formataddr((cfg.from_name, cfg.from_email))
        message["To"] = to
        message["Message-ID"] = make_msgid()
        message.set_content(text)
        if html:
            message.add_alternative(html, subtype="html")
        for name, content, subtype in attachments or []:
            maintype = "image" if subtype in ("png", "jpeg", "jpg", "gif") else "application"
            message.add_attachment(content, maintype=maintype, subtype=subtype, filename=name)

        try:
            if cfg.port == 465:
                context = ssl.create_default_context()
                with smtplib.SMTP_SSL(cfg.host, cfg.port, timeout=cfg.timeout, context=context) as client:
                    if cfg.user:
                        client.login(cfg.user, cfg.password)
                    client.send_message(message)
            else:
                with smtplib.SMTP(cfg.host, cfg.port, timeout=cfg.timeout) as client:
                    client.ehlo()
                    if cfg.use_tls:
                        client.starttls(context=ssl.create_default_context())
                        client.ehlo()
                    if cfg.user:
                        client.login(cfg.user, cfg.password)
                    client.send_message(message)
        except (smtplib.SMTPException, OSError) as exc:
            return MailResult(False, f"smtp_error: {exc.__class__.__name__}")
        return MailResult(True)
