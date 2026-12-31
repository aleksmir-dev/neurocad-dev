# Встроенный чат и база знаний

!lead `create_app(starter=True)` добавляет встроенный чат-ассистент и адаптеры форм. Библиотека индексирует описание приложения, модули (их метаданные, `SETTINGS` и `knowledge.md`) и статьи блога в базу знаний (FTS5) и отвечает на вопросы с опорой на неё.

## Включение чата

```python
from neurocad_dev.back import create_app

app = create_app(auto_discover="app.core", starter=True)
```

Ключ модели — `llm.api_key` в настройках (админка → **Настройки** → ИИ) или в `.env` (`LLM_API_KEY`). По умолчанию — DeepSeek (`https://api.deepseek.com`, модель `deepseek-flash`; выбор — `llm.model`, можно указать другой OpenAI-совместимый endpoint в `llm.base_url`). Системная подсказка — `llm.system_prompt`.

Состояние: `GET /api/chat/config` → `{"title": "Чат поддержки", "llm": {"configured": true, "model": "deepseek-flash", "base_url": "…"}, "models": [...]}`. Ключ в ответе не отдаётся — только `configured`.

## База знаний

- таблицы `nc_knowledge_sources` и `nc_knowledge_chunks` (FTS5);
- источники собираются автоматически: `app` (метаданные и настройки приложения), `module:<name>` (модуль: `TITLE`, `DESCRIPTION`, `UI_PATH`, `MENU`, `SETTINGS`, `KNOWLEDGE` или `knowledge.md` в папке модуля) и `blog` (статьи из `nc_blog_pages`);
- свой источник регистрируется в коде: `register_source(name, collector)` из `neurocad_dev.back.knowledge` — collector получает `(session, manager, nav_id)` и возвращает `SourceSnapshot(version=..., chunks=[ChunkIn(...)])`;
- пересборка: `rebuild(session, manager, nav_id)`; проверка свежести (пересобирает только изменившиеся по версии источники) — `ensure_fresh(...)`, после старта — фоновая `schedule_sync(manager)`;
- поиск: `search(session, nav_id, query, limit)` / `GET /api/chat/knowledge/search?q=&limit=` (только админ) — ищет по русским словоформам (по префиксам и основам слов);
- сводка БЗ: `stats(session, manager, nav_id)` / `GET /api/chat/knowledge` (только админ).

## Как использовать в своём модуле

```python
from neurocad_dev.back.knowledge import SourceSnapshot, register_source, split_markdown

async def _collect(session, manager, nav_id):
    md = "## Лицензии\nТарифы и лимиты сервиса…"
    return SourceSnapshot(version="v1", chunks=split_markdown(md, source="my-docs"))

register_source("my-docs", _collect)
```

Проще всего — положить в папку модуля файл `knowledge.md`: он попадёт в источник `module:<name>` без кода.

## Экраны чата

Чат открывается в доке справа или полноэкранно; для модулей библиотека сама показывает агента модуля: заголовок дока — `TITLE` модуля, приветствие — общее. История диалогов хранится в `nc_chats` (`GET/POST /api/chat/chats`, `GET/DELETE /api/chat/chats/{chat_id}`, `POST /api/chat/chats/{chat_id}/restore`). Прокси модели — `/api/chat/anthropic/{path}` (Anthropic-совместимый).

## Права

Гостю чат доступен только при `chat.guest_chat=true` (иначе — 403); обычным пользователям — при включённой настройке/своём ключе. Если у пользователя свой ключ/провайдер (модуль LLM), системный ключ не нужен.

## Дальше

- [API техподдержки]({{base:api-support}}) — как задать вопрос помощнику по neurocad-dev
- [Модули и навигатор]({{base:modules}})
