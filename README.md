# neurocad-dev

Готовый каркас поверх [FastAPI](https://fastapi.tiangolo.com): `pip install
neurocad-dev`, один `main.py` и `.env` — и у вас работает вход, регистрация с
подтверждением по email, восстановление пароля, профили и админка с
управлением пользователями.

```bash
pip install neurocad-dev uvicorn
```

## Быстрый старт

Создайте пустую папку и два файла:

```python
# main.py
from neurocad_dev.back import create_app

app = create_app()
```

```ini
# .env
SECRET_KEY=сгенерируйте: openssl rand -hex 32
DATABASE_URL=postgresql+asyncpg://user:password@localhost:5432/mysite
# или: DATABASE_URL=sqlite+aiosqlite:///./app.db

APP_TITLE=Мой сайт
SUPERADMIN_EMAIL=admin@example.com
SUPERADMIN_PASSWORD=сложный-пароль
```

```bash
uvicorn main:app --reload
```

Откройте <http://127.0.0.1:8000> — это админка. Войдите под суперадмином.
При первом старте таблицы создаются автоматически, а суперадмин берётся из `.env`.

## Что уже есть

**Аутентификация**

- вход по email **или** имени пользователя, «запомнить меня»;
- регистрация с подтверждением email (письмо через SMTP);
- восстановление пароля по ссылке (одноразовые токены со сроком действия);
- смена пароля и выход — сессия отзывается на сервере сразу;
- пароли: scrypt с солью; JWT в HttpOnly-cookie + серверные сессии;
- лимит попыток входа; ответы не раскрывают, существует ли аккаунт.

**Капча** — выбирается в `.env`:

| `AUTH_CAPTCHA` | Что это |
| --- | --- |
| `math` (по умолчанию) | пример вида «7 × 4», одноразовый, без внешних сервисов |
| `yandex` | Yandex SmartCaptcha (`YANDEX_CAPTCHA_SITE_KEY`, `YANDEX_CAPTCHA_SERVER_KEY`) |
| `cloudflare` | Cloudflare Turnstile (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`) |
| `none` | выключить |

**Админка** (`/admin`, роль `admin`)

- список пользователей: поиск, фильтр по роли и статусу, пагинация;
- создать пользователя, сменить роль, заблокировать/разблокировать, подтвердить
  вручную, удалить, выдать временный пароль;
- нельзя сменить роль себе, заблокировать себя, удалить или разжаловать
  последнего администратора;
- статистика: всего / активных / подтверждённых / админов / новых за 7 дней.

**Профиль** — отображаемое имя, телефон, «о себе», email и username, смена пароля.

**Базы данных** — одна переменная `DATABASE_URL`:

| URL | Драйвер |
| --- | --- |
| `postgresql+asyncpg://…` (также `postgresql://…`, `postgres://…`) | PostgreSQL |
| `sqlite+aiosqlite:///./app.db` | SQLite (WAL, busy_timeout, внешние ключи) |
| `mysql+asyncmy://…` | MySQL / MariaDB |

Схема создаётся при старте. Для миграций используйте Alembic — модели лежат в
`neurocad_dev.back.auth.models`, общий `Base` — `neurocad_dev.db.base`.

**Интерфейс** — React + TypeScript, собирается в пакет (`neurocad_dev/front/dist`)
и раздаётся самим FastAPI: светлая серо-голубая тема, тонкие линии, мелкие
иконки, адаптив (на телефоне меню превращается в строку иконок, таблица
пользователей — в карточки).

## Ваши модули рядом со встроенными

Свои модули в `app/core/<module>/` (пакет экспортирует `router`):

```python
from neurocad_dev.back import create_app

app = create_app(auto_discover="app.core")
```

`auto_discover` подключает каждый модуль, у которого в `__init__.py` есть
`router` (префикс = имя папки, алфавитный порядок, падение при ошибке).
Вручную:

```python
from fastapi import APIRouter

from neurocad_dev import Module


billing = APIRouter(prefix="/billing")


@billing.get("/health")
async def health() -> dict[str, str]:
    return {"ok": "yes"}


app.include_module(Module(name="billing", router=billing))
```

Встроенные зависимости в своих маршрутах:

```python
from fastapi import Depends

from neurocad_dev.back.auth.models import User


@app.get("/whoami")
async def whoami(user: User = Depends(app.state.auth.current_user())) -> dict[str, str]:
    return {"email": user.email}
```

## Настройки (`.env`)

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `SECRET_KEY` | — (генерируется, но сессии не выживут рестарт) | подпись JWT |
| `DATABASE_URL` | `sqlite+aiosqlite:///./app.db` | база |
| `APP_TITLE`, `ENV` | `neurocad-dev`, `dev` | заголовок и окружение |
| `SUPERADMIN_EMAIL` / `_USERNAME` / `_PASSWORD` | — | суперадмин при первом старте |
| `AUTH_REGISTRATION_ENABLED` | `true` | открыта ли регистрация |
| `AUTH_EMAIL_VERIFICATION` | `true` | требовать подтверждение (если SMTP настроен) |
| `AUTH_PASSWORD_RESET_ENABLED` | `true` | восстановление пароля |
| `AUTH_PASSWORD_MIN_LENGTH` | `8` | минимальная длина пароля |
| `AUTH_CAPTCHA` | `math` | `math` / `yandex` / `cloudflare` / `none` |
| `AUTH_ACCESS_TOKEN_MINUTES` | `60` | срок сессии без «запомнить» |
| `AUTH_REMEMBER_DAYS` | `30` | срок сессии с «запомнить» |
| `AUTH_COOKIE_SECURE` | `false` | включите за HTTPS |
| `AUTH_LOGIN_RATE_LIMIT` / `_WINDOW` | `10` / `300` | попыток входа в окне |
| `SMTP_HOST` / `_PORT` / `_USER` / `_PASSWORD` | — | почта |
| `SMTP_FROM_EMAIL` / `_FROM_NAME` | | адрес отправителя |
| `SMTP_TLS` | `true` | STARTTLS (для 465 SSL выбирается автоматически) |
| `BASE_URL` | — | префикс ссылок в письмах, напр. `https://mysite.ru` |

Без SMTP регистрация продолжится без письма-подтверждения, а интерфейс честно
об этом сообщит.

## Примитивы (для своего кода)

| Что | Где |
| --- | --- |
| `App`, `Module`, `Settings`, `create_app` | `neurocad_dev` (корень) |
| `Database` — SQLite / PostgreSQL / MySQL одним объектом | `neurocad_dev.db.database` |
| `Base`, `TimestampMixin` | `neurocad_dev.db.base` |
| `discover_modules("app.core")` | `neurocad_dev.core.discovery` |
| `AppError`, `NotFoundError`, `register_exception_handlers` | `neurocad_dev.core.errors` |
| `BearerAuth(secret).require` / `.optional` | `neurocad_dev.core.dependencies` |
| `setup_cors`, `get_lifespan`, `hash_password`, `Crypto`, `Client` | `neurocad_dev.utils.*` |

Пакет полностью типизирован (`py.typed`).

## Как устроено

```
neurocad_dev/
├── back/               create_app, AuthManager, сервисы и роутеры
│   ├── auth/           User/Profile/Session/ActionToken, сервис, /auth/*
│   ├── admin/          /admin/* — пользователи и статистика
│   ├── profile/        /profile
│   ├── captcha/        math / yandex / cloudflare
│   ├── mail/           SMTP и письма (вёрстка в коде)
│   └── security/       scrypt, JWT
├── front/              React + TS исходники и собранный dist/ (входит в wheel)
├── core/               App, Module, discovery, errors, BearerAuth
├── db/                 Database: sqlite / postgresql / mysql
└── utils/              settings, cors, lifespan, logging, crypto
```

### Разработка пакета

```bash
python -m venv .venv-dev && .venv-dev/bin/pip install -e ".[dev]"
./scripts/build_frontend.sh              # собрать UI в neurocad_dev/front/dist
.venv-dev/bin/python scripts/smoke_auth.py
.venv-dev/bin/python scripts/smoke_test.py
.venv-dev/bin/python scripts/smoke_http.py
python -m build                          # wheel включает front/dist и py.typed
unzip -l dist/*.whl | grep py.typed      # маркер типизации обязан быть
twine check dist/*
```

### Безопасность

- пароли: scrypt (n=2^14, r=8, p=1) с солью, параметры повышаются прозрачно;
- JWT: HS256, cookie `HttpOnly`, `SameSite=Lax`, `Secure` по `AUTH_COOKIE_SECURE`;
  токен привязан к серверной сессии (`sid`);
- выход, смена и сброс пароля отзывают сессии (при смене — все, кроме текущей);
- токены писем хранятся как SHA-256, живут 60 мин (сброс) / 24 ч (подтверждение);
- лимиты на вход и письма; никакой склейки SQL — только SQLAlchemy.

Для продакшена: HTTPS + `AUTH_COOKIE_SECURE=true`, обратный прокси с
`X-Forwarded-For`, регулярный бэкап базы.

## Пример на примитивах

[`examples/main.py`](examples/main.py) — минимальное приложение без встроенной
админки (модуль, JWT, ошибки, БД):

```bash
uvicorn examples.main:app --reload
curl localhost:8000/health              # {"ok":true}
```

## Публикация

GitHub Actions через **Trusted Publishing** (OIDC, без токенов): настроить
publisher'ов на TestPyPI/PyPI (`aleksmir-dev/neurocad-dev`, workflow
`release.yml`, environments `testpypi` / `pypi`) и запустить тег:

```bash
git tag v0.2.0 && git push origin v0.2.0
```

## Версионирование

Semver с первого дня. В `0.x` API может меняться; `1.0.0` — обещание
стабильности. Версия хранится в `neurocad_dev/version.py`, `pyproject.toml` и
git-теге.

## Лицензия

MIT — см. [LICENSE](LICENSE).
