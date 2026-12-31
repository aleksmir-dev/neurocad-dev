# Быстрый старт с neurocad-dev

!lead neurocad-dev — каркас веб-приложений поверх FastAPI: вход и аккаунты, регистрация с подтверждением email, роли, навигатор, модули, админка, настройки, встроенный чат и база знаний. Всё уже есть в пакете — нужны один `main.py` и файл `.env`.

## 1. Установка

```bash
pip install neurocad-dev
```

Команды `uvicorn` и `alembic` приходят вместе с пакетом — отдельно ставить не нужно. Для PostgreSQL/MySQL добавьте драйверы: `pip install "neurocad-dev[db]"`.

Проверить версию: `pip show neurocad-dev` (или `neurocad_dev.__version__`).

## 2. Минимальный проект

Создайте пустую папку и два файла:

```python
# main.py
from neurocad_dev.back import create_app

app = create_app()
```

```ini
# .env
# SECRET_KEY: вставьте результат команды openssl rand -hex 32
SECRET_KEY=вставьте-сюда-ключ
DATABASE_URL=sqlite+aiosqlite:///./app.db
APP_TITLE=Мой сайт
SUPERADMIN_EMAIL=admin@example.com
SUPERADMIN_PASSWORD=сложный-пароль
```

```bash
uvicorn main:app --reload
```

Откройте <http://127.0.0.1:8000> — откроется интерфейс приложения; войдите под суперадмином из `.env`. Таблицы создаются при первом старте, а капча, SMTP и лимиты настраиваются в разделе **Настройки** без правки `.env` и перезапуска.

## 3. Базы данных

Одна переменная `DATABASE_URL` — и всё:

| URL | Драйвер |
| --- | --- |
| `postgresql+asyncpg://…` | PostgreSQL |
| `sqlite+aiosqlite:///./app.db` | SQLite (WAL) |
| `mysql+asyncmy://…` | MySQL / MariaDB |

## 4. Модули и свой фронт

```python
# main.py
app = create_app(auto_discover="app.core", frontend="ui_dist")
```

- `auto_discover` — пакет, где ищутся модули: папка `app/core/<имя>/` с `module.py` (или `<имя>.py`), внутри — `router`; `__init__.py` не нужен, папки с хелперами без кода модуля пропускаются;
- `frontend` — папка со сборкой вашего интерфейса (если она отличается от встроенной);
- `starter=True` подключает встроенный чат и адаптеры форм (`/api/chat/*`, `/api/menu`, `llm.api_key` в настройках);
- свой экран модуля: `app/core/<имя>/front/entry.tsx` → `neurocad-dev frontend && cd front && npm install && npm run build`.

Вручную модуль можно подключить без `auto_discover`:

```python
from neurocad_dev import Module

app.include_module(Module(name="billing", router=billing_router))
```

## 5. Миграции

```bash
neurocad-dev migrate
```

При запуске без `migrate=True` схема создаётся автоматически (`create_all`) — удобно для разработки. Для продакшена: `app = create_app(migrate=True)` и `neurocad-dev migrate` в деплое.

## 6. Данные и настройки

- настройки сайта (название, капча, SMTP, LLM-ключ, лимиты) — в админке, `/core/webapp/0/settings`; сохранённое лежит в `nc_settings` и важнее `.env`;
- капча: `math` (по умолчанию), `yandex` (SmartCaptcha), `cloudflare` (Turnstile), `none`;
- свой служебный код может читать/писать настройки через `neurocad_dev.back.settings_store.SettingsStore`.

## Дальше

- [Модули и навигатор]({{base:modules}}) — модуль `app/core/<имя>`, карточки и права;
- [Вход, аккаунты и соцсети]({{base:auth}}) — регистрация, роли, `AuthProvider` (Яндекс/VK ID/Сбер ID/Mail.ru/MAX подключаются внешним модулем);
- [Админка и настройки]({{base:admin}}) — пользователи, роли, настройки, SMTP, капча;
- [Встроенный чат и база знаний]({{base:chat}}) — `starter=True` и FTS5;
- [Частые вопросы]({{base:faq}}).
