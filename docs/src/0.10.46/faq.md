# Частые вопросы

## Как начать новый проект?

```bash
pip install neurocad-dev
```

Два файла — `main.py` (`app = create_app()`) и `.env` (`SECRET_KEY`, `DATABASE_URL`, `APP_TITLE`, `SUPERADMIN_*`) — и `uvicorn main:app --reload`. Подробно: [Быстрый старт]({{base:quickstart}}).

## Нужно ли что-то ставить для фронта?

Нет. Встроенный интерфейс (React) уже в wheel пакета. Свой интерфейс с экранами модулей: `neurocad-dev frontend`, затем `cd front && npm install && npm run build` и `create_app(frontend="ui_dist")`.

## Как подключить свой модуль?

Папка `app/core/<имя>/module.py` с `router = APIRouter(...)`, `TITLE`, `VERSION` и `create_app(auto_discover="app.core")`. Экран — `app/core/<имя>/front/entry.tsx` (`defineModule`). Подробно: [Модули и навигатор]({{base:modules}}).

## Как настроить вход через Яндекс / VK ID / Сбер ID / Mail.ru / MAX?

В библиотеке нет встроенных соцпровайдеров — есть расширяемые **провайдеры входа** (`AuthProvider`): модуль регистрирует класс (`register_provider(...)`) с методом `authenticate`, а библиотека сама рисует его на странице входа и ведёт сессию. Свой вход (корпоративный, SMS, MAX-мини-приложение) — по примеру в статье [Вход, аккаунты и соцсети]({{base:auth}}).

## Почему `__init__.py` в модуле ломает старт?

Пустой `__init__.py` перехватывает пакет — у него нет `router`. Не создавайте `__init__.py` в папках модулей; библиотека прямо напишет: *remove orders/__init__.py*.

## Какие базы поддерживаются?

SQLite (`sqlite+aiosqlite:///./app.db`, по умолчанию), PostgreSQL (`postgresql+asyncpg://…`) и MySQL/MariaDB (`mysql+asyncmy://…`) — одна переменная `DATABASE_URL`. Подробно: [База данных и миграции]({{base:database}}).

## Как выкладывать изменения схемы в прод?

`create_app(migrate=True)` и `neurocad-dev migrate` в деплое. Разработка — можно без миграций: таблицы создаются при старте.

## Как работает встроенный чат и нужен ли ключ?

`create_app(starter=True)`; ключ — `llm.api_key` в настройках (по умолчанию DeepSeek, можно свой OpenAI-совместимый endpoint). Чат отвечает по базе знаний библиотеки. Подробно: [Встроенный чат и база знаний]({{base:chat}}).

## Как спросить помощника программно / подключить техподдержку?

`POST https://help.neurocad-dev.ru/api/help/ask` (JSON `{"question": …}`) или OpenAI-совместимый `POST /api/help/v1/chat/completions`. Подробно: [API техподдержки]({{base:api-support}}).

## Почему поиск не находит мою статью?

База знаний пересобирается при изменении источников (`ensure_fresh`): у модуля изменился `TITLE`/`SETTINGS`/`knowledge.md`, у блога — `nc_blog_pages`. Принудительно — `rebuild(session, manager, nav_id)`; проверить поиск — `GET /api/chat/knowledge/search?q=` (только админ).

## Где смотреть историю изменений?

`CHANGELOG.md` и `RELEASE_NOTES.md` в репозитории библиотеки. Текущая версия — `neurocad_dev.version.__version__` или `pip show neurocad-dev`.

## Лицензия?

Каркас приложения — MIT; провайдерство приложений — коммерческая (Часть II LICENSE в репозитории).
