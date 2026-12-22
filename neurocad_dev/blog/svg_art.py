# app/svg_art.py
"""
Генератор уникальных адаптивных SVG-иллюстраций для статей.

Почему SVG:
  • нет внешних файлов → не грузится картинка отдельно, нет проблем с лицензиями;
  • идеально масштабируется и выглядит чётко на ретине;
  • можно подвязать к теме сайта (CSS-переменные), тогда иллюстрация
    автоматически подстраивается под светлую/тёмную тему;
  • уникальные для каждой статьи, чтобы Яндекс не считал контент дублем.

Все рисунки строятся детерминированно из slug: одинаковый slug → одна
и та же картинка, разные статьи → разные иллюстрации.

Форматы вывода:
  svg_bytes(slug, title)        — готовая SVG-строка (для отдачи /api/blog/svg/...)
  svg_data_uri(slug, title)     — data:image/svg+xml для встраивания в <img>

Иллюстрация всегда ведёт себя как адаптивная: viewBox + width=100%,
высота задаётся отношением — на телефоне и десктопе не «плывёт».
"""

from __future__ import annotations

import hashlib
import math
import re
from html import escape

# Палитра — совпадает с дизайн-токенами сайта (src/app/aai.css)
ACCENT = "#3b5bdb"
ACCENT_2 = "#5c7cfa"
PURPLE = "#7c3aed"
GREEN = "#0f9d58"
AMBER = "#d97706"
PALETTES = [
    (ACCENT, ACCENT_2, PURPLE),
    (GREEN, "#34d399", ACCENT),
    (AMBER, "#f59e0b", PURPLE),
    (PURPLE, ACCENT_2, GREEN),
    (ACCENT, "#22d3ee", PURPLE),
    ("#0d9488", "#2dd4bf", "#3b5bdb"),   # бирюза
    ("#c2410c", "#fb923c", "#7c3aed"),   # тёплый коралл
    ("#2563eb", "#60a5fa", "#0ea5e9"),   # синий
    ("#be185d", "#f472b6", "#7c3aed"),   # малиновый
    ("#4d7c0f", "#a3e635", "#0d9488"),   # оливковый
]

VIEW_W = 720
VIEW_H = 320


def _seed(slug: str) -> int:
    return int(hashlib.sha256(slug.encode("utf-8")).hexdigest()[:12], 16)


def _rng(state: int):
    """Детерминированный xorshift32 — без зависимости от random()."""
    x = state & 0xFFFFFFFF or 1

    def nxt() -> float:
        nonlocal x
        x ^= (x << 13) & 0xFFFFFFFF
        x ^= x >> 17
        x ^= (x << 5) & 0xFFFFFFFF
        return (x & 0xFFFFFFFF) / 0xFFFFFFFF

    return nxt


def _wrap_title(text: str, per_line: int = 26, max_lines: int = 3) -> list[str]:
    words = re.sub(r"\s+", " ", (text or "").strip()).split(" ")
    lines: list[str] = []
    cur = ""
    for w in words:
        if not cur:
            cur = w
        elif len(cur) + 1 + len(w) <= per_line:
            cur += " " + w
        else:
            lines.append(cur)
            cur = w
            if len(lines) == max_lines:
                break
    if cur and len(lines) < max_lines:
        lines.append(cur)
    if len(lines) == max_lines and words:
        # добавь многоточие, если текст не поместился
        joined = " ".join(lines).split(" ")
        if len(joined) < len(words):
            lines[-1] = lines[-1].rstrip(" .,") + "…"
    return lines


def svg_bytes(slug: str, title: str = "", variant: str = "hero", with_text: bool = True) -> str:
    """Собирает SVG-иллюстрацию.

    variant: hero (статья) / card (превью).
    with_text=False — только графика (текст заголовка выводит HTML карточки).
    """
    seed = _seed(slug or title or "article")
    rnd = _rng(seed)

    c1, c2, c3 = PALETTES[seed % len(PALETTES)]
    w, h = (VIEW_W, VIEW_H) if variant == "hero" else (VIEW_W, 400)
    gid = f"g{seed % 90000}"

    # ——— фон: мягкие градиентные круги (без наезда на текст) ———
    blobs = []
    for i in range(3):
        cx = 120 + rnd() * (w - 240)
        cy = 30 + rnd() * (h * 0.48)
        r = 70 + rnd() * 100
        col = (c1, c2, c3)[i]
        blobs.append(
            f'<circle cx="{cx:.0f}" cy="{cy:.0f}" r="{r:.0f}" fill="{col}" opacity="{0.09 + i * 0.025:.2f}"/>'
        )

    # ——— сетка ———
    grid = []
    step = 48
    for gx in range(0, w + step, step):
        grid.append(f'<line x1="{gx}" y1="0" x2="{gx}" y2="{h}" stroke="{c1}" stroke-opacity="0.055" stroke-width="1"/>')
    for gy in range(0, h + step, step):
        grid.append(f'<line x1="0" y1="{gy}" x2="{w}" y2="{gy}" stroke="{c1}" stroke-opacity="0.055" stroke-width="1"/>')

    # ——— «стеклянная карточка» с графиком ———
    if with_text:
        card_x, card_y = 44, 34
        card_w, card_h = w - 88, h * 0.44
    else:
        # без подписи карточку центрируем и делаем крупнее
        card_x, card_y = 44, (h - h * 0.62) / 2
        card_w, card_h = w - 88, h * 0.62
    base = card_y + card_h * 0.78

    n = 13
    pts = []
    level = 0.55 + rnd() * 0.2
    for i in range(n):
        px = card_x + 20 + (card_w - 40) * i / (n - 1)
        # наклон тренда + волна + шум — сглаженный, без скачков
        trend = 0.55 + 0.32 * (i / (n - 1))
        wave = math.sin(i * 0.85 + (seed % 5)) * 0.13
        noise = (rnd() - 0.5) * 0.10
        v = max(0.12, min(0.97, level * trend + wave + noise))
        pts.append((px, card_y + card_h - 14 - v * (card_h - 28)))

    line_d = f"M{pts[0][0]:.1f},{pts[0][1]:.1f} " + " ".join(
        f"L{x:.1f},{y:.1f}" for x, y in pts[1:]
    )
    area_d = (
        line_d
        + f" L{pts[-1][0]:.1f},{card_y + card_h - 14:.1f}"
        + f" L{pts[0][0]:.1f},{card_y + card_h - 14:.1f} Z"
    )

    dots = []
    for i, (px, py) in enumerate(pts):
        if i % 4 == 2:
            dots.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="9" fill="{c2}" opacity="0.18"/>')
            dots.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="4.5" fill="{c2}"/>')

    # ——— заголовок: в нижней зоне, без пересечения с графиком ———
    lines = _wrap_title(title or slug.replace("-", " "), per_line=30, max_lines=2) if with_text else []
    text_top = h - 92
    text_el = []
    for i, ln in enumerate(lines):
        text_el.append(
            f'<text x="44" y="{text_top + i * 27}" font-family="system-ui, Segoe UI, Roboto, sans-serif" '
            f'font-size="21" font-weight="700" fill="currentColor" opacity="0.9">{escape(ln)}</text>'
        )

    # ——— нижняя линия-акцент ———
    badge = ""
    if with_text:
        badge = (
            f'<g transform="translate(44,{h - 34})">'
            f'<rect width="188" height="22" rx="11" fill="{c1}" opacity="0.12"/>'
            f'<text x="12" y="15.5" font-family="system-ui, Segoe UI, Roboto, sans-serif" font-size="11.5" '
            f'font-weight="600" fill="{c1}">DeepSeek · без суточных квот</text></g>'
        )

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="100%" '
        f'preserveAspectRatio="xMidYMid meet" role="img" '
        f'aria-label="{escape(title or slug)}" class="blog-svg">'
        f"<defs><linearGradient id=\"{gid}\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\">"
        f'<stop offset="0%" stop-color="{c2}" stop-opacity="0.42"/>'
        f'<stop offset="100%" stop-color="{c1}" stop-opacity="0.02"/>'
        f"</linearGradient></defs>"
        f"{''.join(blobs)}{''.join(grid)}"
        f'<rect x="{card_x}" y="{card_y}" width="{card_w}" height="{card_h:.0f}" rx="22" '
        f'fill="{c1}" fill-opacity="0.035" stroke="{c1}" stroke-opacity="0.16" stroke-width="1.5"/>'
        f'<path d="{area_d}" fill="url(#{gid})"/>'
        f'<path d="{line_d}" fill="none" stroke="{c1}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>'
        f"{''.join(dots)}"
        f"{''.join(text_el)}"
        f"{badge}"
        f"</svg>"
    )
def svg_data_uri(slug: str, title: str = "", variant: str = "hero", with_text: bool = True) -> str:
    """data-URI, чтобы вставить SVG прямо в <img src="...">."""
    from urllib.parse import quote

    raw = svg_bytes(slug, title, variant, with_text)
    return "data:image/svg+xml;charset=utf-8," + quote(raw, safe="")


def svg_card_data_uri(slug: str) -> str:
    """Графика для превью в карточках: без текста, крупная, адаптивная.

    data-URI вместо сетевого запроса: карточка не ждёт отдельную картинку,
    а при смене темы перерисовывается вместе со страницей.
    """
    return svg_data_uri(slug, "", "card", with_text=False)


# ---------------------------------------------------------------------------
# Обложка для соцсетей (og:image) — 1200×630, самое важное для CTR из ВК/Telegram
# ---------------------------------------------------------------------------

OG_W, OG_H = 1200, 630


def svg_og_image(slug: str, title: str = "", subtitle: str = "") -> str:
    """Социальная обложка 1200×630 с крупным заголовком.

    Фон и палитра — те же, что у иллюстрации статьи, поэтому превью
    узнаваемо и выглядит «своим». Текст всегда внутри safe-zone.
    """
    seed = _seed(slug or title or "og")
    rnd = _rng(seed)
    c1, c2, c3 = PALETTES[seed % len(PALETTES)]
    gid = f"og{seed % 60000}"

    blobs = []
    for i in range(3):
        cx = 120 + rnd() * (OG_W - 240)
        cy = 60 + rnd() * (OG_H - 120)
        r = 180 + rnd() * 220
        blobs.append(
            f'<circle cx="{cx:.0f}" cy="{cy:.0f}" r="{r:.0f}" fill="{(c1, c2, c3)[i]}" opacity="0.16"/>'
        )

    lines = _wrap_title(title or slug.replace("-", " "), per_line=24, max_lines=3)
    head = []
    for i, ln in enumerate(lines):
        head.append(
            f'<text x="80" y="{330 + i * 78}" font-family="system-ui, Segoe UI, Roboto, sans-serif" '
            f'font-size="62" font-weight="800" fill="#ffffff" letter-spacing="-1.5">{escape(ln)}</text>'
        )

    sub = (
        f'<text x="80" y="{330 + len(lines) * 78 - 18}" font-family="system-ui, Segoe UI, Roboto, sans-serif" '
        f'font-size="25" fill="#ffffff" opacity="0.84">{escape(subtitle[:74])}</text>'
        if subtitle else ""
    )

    # фирменный бейдж
    badge = (
        '<g transform="translate(80,92)">'
        f'<rect width="46" height="46" rx="13" fill="#ffffff" opacity="0.18"/>'
        '<text x="23" y="32" text-anchor="middle" font-family="system-ui, Segoe UI, Roboto, sans-serif" '
        'font-size="26" font-weight="800" fill="#ffffff">A</text>'
        '<text x="62" y="31" font-family="system-ui, Segoe UI, Roboto, sans-serif" '
        'font-size="26" font-weight="700" fill="#ffffff">Ассистент</text>'
        "</g>"
    )

    # плашку ставим под подзаголовок, но не ближе 12px к нему
    sub_y = 330 + len(lines) * 78 - 14
    tag_y = max(sub_y + 34, OG_H - 92)
    tag = (
        f'<g transform="translate(80,{tag_y})">'
        f'<rect width="250" height="38" rx="19" fill="#ffffff" opacity="0.16"/>'
        f'<text x="18" y="26" font-family="system-ui, Segoe UI, Roboto, sans-serif" '
        f'font-size="19" font-weight="600" fill="#ffffff">DeepSeek · без суточных квот</text></g>'
    )

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {OG_W} {OG_H}" width="{OG_W}" height="{OG_H}" '
        f'role="img" aria-label="{escape(title or slug)}">'
        f"<defs><linearGradient id=\"{gid}\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\">"
        f'<stop offset="0%" stop-color="{c1}"/><stop offset="100%" stop-color="{c3}"/>'
        f"</linearGradient></defs>"
        f'<rect width="{OG_W}" height="{OG_H}" fill="url(#{gid})"/>'
        f"{''.join(blobs)}"
        f"{badge}{''.join(head)}{sub}{tag}"
        f"</svg>"
    )
