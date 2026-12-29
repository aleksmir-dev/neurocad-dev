# neurocad_dev/back/knowledge/sources.py
#
# Источники знаний и их сборщики (collector):
#
#   app             — само приложение: название, разделы, настройки (SETTINGS_DEFS);
#   module:<name>   — модуль: TITLE, DESCRIPTION, UI_PATH, MENU, SETTINGS
#                     + необязательный KNOWLEDGE (markdown или список чанков)
#                     + knowledge.md в папке модуля;
#   blog            — статьи (таблица nc_blog_pages): html → текст → чанки;
#   (любой свой)    — register_source(name, collector).
#
# Collector: ``async def (session, manager, nav_id) -> SourceSnapshot``.
# SourceSnapshot: version (строка — меняется → чанки источника пересобираются)
# и chunks (список ChunkIn).

from __future__ import annotations

import hashlib
import html as html_lib
import logging
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Awaitable, Callable

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from .provider import ChunkIn

__all__ = [
    "SourceSnapshot",
    "KnowledgeCollector",
    "register_source",
    "registered_sources",
    "collect_all",
    "MAX_CHUNK_CHARS",
]

logger = logging.getLogger("neurocad_dev.knowledge.sources")

MAX_CHUNK_CHARS = 1500


@dataclass(slots=True)
class SourceSnapshot:
    version: str
    chunks: list[ChunkIn] = field(default_factory=list)


KnowledgeCollector = Callable[[AsyncSession, Any, int], Awaitable[SourceSnapshot]]

_COLLECTORS: dict[str, KnowledgeCollector] = {}


def register_source(name: str, collector: KnowledgeCollector) -> None:
    """Добавить источник знаний ('' — имя не должно совпадать со встроенными)."""
    _COLLECTORS[name] = collector


def registered_sources() -> dict[str, KnowledgeCollector]:
    return dict(_COLLECTORS)


def _hash(text_value: str) -> str:
    return hashlib.sha1(text_value.encode("utf-8", "ignore")).hexdigest()[:16]


def split_markdown(md: str, *, source: str, max_chars: int = MAX_CHUNK_CHARS) -> list[ChunkIn]:
    """Разбить markdown на чанки по заголовкам ``##``/``###`` (длинные — режем)."""
    lines = (md or "").replace("\r\n", "\n").split("\n")
    sections: list[tuple[str, list[str]]] = []
    cur_title = ""
    buf: list[str] = []

    def flush() -> None:
        body = "\n".join(buf).strip()
        if body:
            sections.append((cur_title, buf[:]))
        buf.clear()

    for line in lines:
        m = re.match(r"^\s{0,3}#{1,3}\s+(.+?)\s*#*\s*$", line)
        if m:
            flush()
            cur_title = m.group(1).strip()
            continue
        buf.append(line)
    flush()
    if not sections:
        body = (md or "").strip()
        if not body:
            return []
        sections = [("", body.split("\n"))]

    out: list[ChunkIn] = []
    for i, (title, body_lines) in enumerate(sections):
        body = "\n".join(body_lines).strip()
        if not body and not title:
            continue
        anchor = re.sub(r"[^0-9a-zA-ZА-Яа-яЁё_-]+", "-", (title or f"s{i + 1}").lower()).strip("-") or f"s{i + 1}"
        parts = [body[j : j + max_chars] for j in range(0, len(body), max_chars)] or [""]
        for n, part in enumerate(parts):
            key = f"{source}:{anchor}" + (f"-{n + 1}" if len(parts) > 1 else "")
            out.append(ChunkIn(key=key, title=title[:300], text=part))
    return out


_HTML_TAG = re.compile(r"<[^>]+>")
_HTML_STYLE = re.compile(r"<(style|script)[^>]*>.*?</\1>", re.S | re.I)


def html_to_text(html: str) -> str:
    """HTML статьи → простой текст (абзацы/заголовки сохраняем переводами строк)."""
    body = _HTML_STYLE.sub(" ", html or "")
    body = re.sub(r"(?i)</(p|div|h[1-6]|li|tr|section|article)>", "\n", body)
    body = re.sub(r"(?i)<br\s*/?>", "\n", body)
    body = _HTML_TAG.sub(" ", body)
    body = html_lib.unescape(body)
    body = re.sub(r"[ \t]+", " ", body)
    body = re.sub(r"\n\s*\n+", "\n\n", body)
    return body.strip()


# ---------------------------------------------------------------- app


async def _collect_app(session: AsyncSession, manager: Any, nav_id: int) -> SourceSnapshot:
    """Знания о самом приложении: название, разделы, ключевые настройки."""
    from neurocad_dev.back.settings_store import GROUP_TITLES, SETTING_DEFS

    from neurocad_dev.back.settings_store import SettingsStore as _Store

    app_title = str(await _Store(session, manager.settings).get("app.title") or "") or "Приложение"

    chunks: list[ChunkIn] = []
    chunks.append(
        ChunkIn(
            key="app:about",
            title=f"О приложении «{app_title}»",
            text=(
                f"Это веб-приложение «{app_title}» на платформе neurocad-dev.\n"
                "Устройство: Навигатор (карточки модулей и папки), Пользователи, Роли, Авторизация, "
                "Модули, Почта, LLM (ИИ), Чат, Legal, Домены, Настройки. У каждого приложения "
                "свои пользователи, роли, настройки, домен и база знаний.\n"
                "Вход — по e-mail и паролю или через провайдеров входа (если подключены). "
                "Регистрация, подтверждение e-mail, восстановление пароля — в разделе «Авторизация».\n"
                "Чат-поддержка отвечает на вопросы о приложении и его модулях по базе знаний."
            ),
            tags="приложение, о приложении, справка",
        )
    )

    # разделы приложения — что где настраивается
    sections = {
        "auth": "Авторизация: регистрация, вход, восстановление пароля, подтверждение e-mail, капча, минимальная длина пароля.",
        "sessions": "Настройки → сессии: срок сессии, «запомнить» на N дней, cookie только по HTTPS, лимиты попыток входа.",
        "smtp": "Почта: SMTP-сервер (хост, порт, логин, пароль, отправитель), адрес сайта для ссылок в письмах.",
        "llm": "LLM (ИИ): ключ API, модель (deepseek-flash / deepseek-reasoner), адрес API, системная подсказка ассистента.",
        "legal": "Legal: тексты правовых документов подвала — политика конфиденциальности, пользовательское соглашение, правила, контакты (/legal/:doc).",
        "caddy": "Домены: Caddy Admin API, upstream, apex, путь к Caddyfile. Домен привязывается к экземпляру приложения в его окне.",
        "app": "Настройки: поведение сайта — гостевой навигатор, стартовая карточка экземпляра, домашняя страница вошедшего.",
    }
    for group, desc in sections.items():
        chunks.append(ChunkIn(key=f"app:section:{group}", title=GROUP_TITLES.get(group, group), text=desc, tags=f"раздел, {group}"))

    # ключевые настройки (что есть в SETTINGS_DEFS, без секретов)
    by_group: dict[str, list[str]] = {}
    for d in SETTING_DEFS:
        if d.secret:
            continue
        line = f"— {d.label}" + (f": {d.hint}" if getattr(d, "hint", "") else "")
        by_group.setdefault(d.group, []).append(line)
    for group, lines in by_group.items():
        title = GROUP_TITLES.get(group, group)
        chunks.append(
            ChunkIn(
                key=f"app:settings:{group}",
                title=f"Настройки: {title}",
                text="Настройки раздела (можно изменить в админке):\n" + "\n".join(lines),
                tags=f"настройки, {group}",
            )
        )

    ver = _hash(app_title + "|" + "|".join(d.key + d.label for d in SETTING_DEFS) + "|".join(sections.values()))
    return SourceSnapshot(version=f"v1:{ver}", chunks=chunks)


# ---------------------------------------------------------------- modules


def _module_dir(manager: Any, name: str) -> Path | None:
    """Папка модуля в корне модулей проекта (если найдена)."""
    for root, package in (getattr(manager, "module_roots", {}) or {}).items():
        pkg_dir = Path(root)
        # root — путь к пакету app.core, модули лежат внутри него
        candidate = pkg_dir / name
        if candidate.is_dir():
            return candidate
    return None


async def _collect_module(session: AsyncSession, manager: Any, name: str, nav_id: int) -> SourceSnapshot:
    from neurocad_dev.back.nav.service import _MODULE_DOCS  # noqa: PLC2701 — документ модуля

    doc = _MODULE_DOCS.get(name)
    if doc is None:
        return SourceSnapshot(version="", chunks=[])

    title = str(getattr(doc, "TITLE", "") or name)
    desc = str(getattr(doc, "DESCRIPTION", "") or "")
    version = str(getattr(doc, "VERSION", "") or "")
    ui_path = str(getattr(doc, "UI_PATH", "") or "")
    menu = getattr(doc, "MENU_ITEMS", None) or getattr(doc, "MENU", None) or []

    parts: list[str] = [f"Модуль «{title}»."]
    if desc:
        parts.append(desc)
    if ui_path:
        parts.append(f"Экран модуля: {ui_path}")
    if isinstance(menu, list) and menu:
        menu_lines = [f"· {m.get('title') or m.get('key')} — {m.get('path')}" for m in menu if isinstance(m, dict)]
        if menu_lines:
            parts.append("Пункты меню модуля:\n" + "\n".join(menu_lines))

    chunks: list[ChunkIn] = [
        ChunkIn(key=f"module:{name}:about", title=f"Модуль «{title}»", text="\n\n".join(parts), tags=f"модуль, {name}")
    ]

    # настройки модуля (SETTINGS)
    raw_settings = getattr(doc, "SETTINGS", None) or []
    if raw_settings:
        lines: list[str] = []
        for s in raw_settings:
            if not isinstance(s, dict):
                continue
            label = s.get("label") or s.get("key")
            hint = s.get("hint") or ""
            lines.append(f"— {label}" + (f": {hint}" if hint else ""))
        if lines:
            chunks.append(
                ChunkIn(
                    key=f"module:{name}:settings",
                    title=f"Настройки модуля «{title}»",
                    text="Настройки модуля (админка → «Настройки» модуля):\n" + "\n".join(lines),
                    tags=f"настройки, модуль, {name}",
                )
            )

    # KNOWLEDGE: markdown-строка или список чанков
    knowledge = getattr(doc, "KNOWLEDGE", None)
    if isinstance(knowledge, str) and knowledge.strip():
        chunks.extend(split_markdown(knowledge, source=f"module:{name}"))
    elif isinstance(knowledge, (list, tuple)):
        for i, item in enumerate(knowledge):
            if isinstance(item, str) and item.strip():
                chunks.extend(split_markdown(item, source=f"module:{name}"))
            elif isinstance(item, dict):
                chunks.append(
                    ChunkIn(
                        key=str(item.get("key") or f"module:{name}:k{i + 1}"),
                        title=str(item.get("title") or title),
                        text=str(item.get("text") or ""),
                        tags=str(item.get("tags") or f"модуль, {name}"),
                    )
                )

    # knowledge.md в папке модуля (необязательный файл)
    folder = _module_dir(manager, name)
    if folder is not None:
        md = folder / "knowledge.md"
        if md.is_file():
            try:
                chunks.extend(split_markdown(md.read_text(encoding="utf-8"), source=f"module:{name}"))
            except Exception as exc:  # noqa: BLE001
                logger.warning("knowledge.md of module %s unreadable: %s", name, exc)

    ver = _hash(version + "|" + "|".join(c.key + _hash(c.title + c.text) for c in chunks))
    return SourceSnapshot(version=f"{version or '0'}:{ver}", chunks=chunks)


# ---------------------------------------------------------------- blog


async def _collect_blog(session: AsyncSession, manager: Any, nav_id: int) -> SourceSnapshot:
    """Статьи блога (nc_blog_pages) → чанки."""
    try:
        rows = (
            await session.execute(
                text(
                    "SELECT nav_id, id, title, html, updated_at FROM nc_blog_pages "
                    "WHERE nav_id = :nav OR nav_id IN (SELECT id FROM nc_nav WHERE module = 'blog') "
                    "ORDER BY nav_id, id"
                ),
                {"nav": nav_id},
            )
        ).all()
    except Exception:  # noqa: BLE001 — таблицы нет (модуль блога не установлен)
        return SourceSnapshot(version="", chunks=[])

    chunks: list[ChunkIn] = []
    sig: list[str] = []
    for page_nav_id, page_id, title, html, updated_at in rows:
        body = html_to_text(html or "")
        if not body and not title:
            continue
        head = f"# {title or page_id}\n\n"
        full = head + body
        # id страницы «index» одинаков у всех статей — ключ делаем по (nav_id, id)
        name = f"{page_nav_id}:{page_id}"
        for i, part in enumerate(
            [full[j : j + MAX_CHUNK_CHARS] for j in range(0, len(full), MAX_CHUNK_CHARS)] or [""]
        ):
            chunks.append(
                ChunkIn(
                    key=f"blog:{name}" + (f":{i + 1}" if i else ""),
                    title=f"Статья: {title or page_id}",
                    text=part,
                    tags="статья, блог, справка",
                )
            )
        sig.append(f"{page_nav_id}:{page_id}:{updated_at}:{len(body)}")
    ver = _hash("|".join(sig))
    return SourceSnapshot(version=f"v1:{ver}", chunks=chunks)


# встроенные источники
async def _collect_app_0(session: AsyncSession, manager: Any, nav_id: int) -> SourceSnapshot:
    return await _collect_app(session, manager, nav_id)


async def _collect_blog_0(session: AsyncSession, manager: Any, nav_id: int) -> SourceSnapshot:
    return await _collect_blog(session, manager, nav_id)


register_source("app", _collect_app_0)
register_source("blog", _collect_blog_0)


# ---------------------------------------------------------------- сбор всех


async def collect_all(session: AsyncSession, manager: Any, nav_id: int = 0) -> list[tuple[str, SourceSnapshot]]:
    """Собрать снимки всех источников: встроенные + модули из каталога + свои."""
    from neurocad_dev.back.nav.models import NavModule

    out: list[tuple[str, SourceSnapshot]] = []
    for name, collector in registered_sources().items():
        if name.startswith("module:"):
            continue
        try:
            out.append((name, await collector(session, manager, nav_id)))
        except Exception as exc:  # noqa: BLE001 — источник не должен ломать сборку
            logger.warning("knowledge source %s failed: %s", name, exc)

    # модули (каталог nc_modules: только присутствующие в коде)
    rows = (
        await session.execute(select(NavModule).where(NavModule.is_present.is_(True)))
    ).scalars().all()
    for row in rows:
        try:
            snap = await _collect_module(session, manager, row.name, nav_id)
        except Exception as exc:  # noqa: BLE001
            logger.warning("knowledge module %s failed: %s", row.name, exc)
            continue
        if snap.chunks:
            out.append((f"module:{row.name}", snap))

    # свои «module:*» коллекторы (если кто-то зарегистрировал вручную)
    for name, collector in registered_sources().items():
        if not name.startswith("module:"):
            continue
        try:
            snap = await collector(session, manager, nav_id)
            if snap.chunks:
                out.append((name, snap))
        except Exception as exc:  # noqa: BLE001
            logger.warning("knowledge source %s failed: %s", name, exc)
    return out
