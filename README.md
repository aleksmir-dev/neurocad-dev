# README.md

Готовый каркас поверх [FastAPI](https://fastapi.tiangolo.com): `pip install
neurocad-dev`, один `main.py` и `.env` — и у вас работает вход (включая Яндекс,
VK ID, Сбер ID, Mail.ru и MAX), регистрация с подтверждением по email,
восстановление пароля, профили и админка с управлением пользователями и
настройками.

```bash
pip install neurocad-dev
```

`uvicorn` и `alembic` приходят вместе с пакетом — отдельно ставить не нужно.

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
Таблицы создаются при первом старте, суперадмин берётся из `.env`, а капча,
SMTP, соцвход и лимиты настраиваются в разделе **Настройки** — без правки
`.env` и перезапуска.

## Что уже есть

**Вход и аккаунты**

- вход по email **или** имени пользователя, «запомнить меня»;
- **вход через Яндекс, VK ID, Сбер ID, Mail.ru и MAX**; провайдер, который не
  включён, пользователю не показывается и недоступен (404);
- регистрация с подтверждением email (письмо через SMTP);
- восстановление пароля по ссылке (одноразовые токены со сроком действия);
- смена пароля и выход — сессия отзывается на сервере сразу;
- привязка/отвязка соцсетей в профиле; нельзя отвязать последний способ входа,
  не задав пароль;
- пароли: scrypt с солью; JWT в HttpOnly-cookie + серверные сессии;
- лимит попыток входа; ответы не раскрывают, существует ли аккаунт.

**Капча** — `math` (по умолчанию, свой одноразовый пример), `yandex`
(SmartCaptcha), `cloudflare` (Turnstile) или `none`. Выбор и ключи — в админке
(или `AUTH_CAPTCHA` и `YANDEX_CAPTCHA_*` / `TURNSTILE_*` в `.env`).

**Админка** (`/admin`, роль `admin`)

- список пользователей: поиск, фильтр по роли и статусу, пагинация;
- создать пользователя, сменить роль, заблокировать/разблокировать, подтвердить
  вручную, удалить, выдать временный пароль;
- нельзя сменить роль себе, заблокировать себя, удалить или разжаловать
  последнего администратора;
- статистика: всего / активных / подтверждённых / админов / новых за 7 дней /
  соцвходов;
- **настройки**: регистрация, подтверждение email, длина пароля, капча, сессии,
  лимиты, SMTP, `BASE_URL` и каждый соцпровайдер — с переключателем и списком
  разрешённых email/доменов (например, только `@company.ru`).

**Профиль** — отображаемое имя, телефон, «о себе», email и username, смена
пароля и способы входа (привязать/отвязать соцсеть).

**Базы данных** — одна переменная `DATABASE_URL`:

| URL | Драйвер |
| --- | --- |
| `postgresql+asyncpg://…` (также `postgresql://…`, `postgres://…`) | PostgreSQL |
| `sqlite+aiosqlite:///./app.db` | SQLite (WAL, busy_timeout, внешние ключи) |
| `mysql+asyncmy://…` | MySQL / MariaDB |

Схема создаётся при старте; миграции — см. раздел «Миграции».

**Интерфейс** — React + TypeScript, входит в wheel и раздаётся самим FastAPI:
светлая серо-голубая тема, тонкие линии, мелкие иконки, скелетоны вместо
крутилок, заметный фокус с клавиатуры, адаптив (на телефоне меню — строка
иконок, таблица — карточки, кнопка «Сохранить» — на всю ширину).

## Соцвход: как подключить

1. Создайте приложение у провайдера, Redirect URL:
   `<BASE_URL>/auth/social/<provider>/callback` (`yandex`, `vk`, `sber`, `mail`,
   `max`).
2. Админка → **Настройки** → карточка провайдера: включите «Включить вход»,
   вставьте Client ID и Client Secret (для MAX — токен бота и `@username`).
3. Кнопки появятся на входе и регистрации, в профиле — «Привязать».

Нюансы: Яндекс — `login:email login:info`; VK ID — PKCE (S256) и `device_id`;
Сбер ID — OIDC с проверкой `nonce`; Mail.ru — `oauth.mail.ru/userinfo`;
MAX — своего OAuth нет, вход идёт в мини-приложении MAX, подпись `initData`
(HMAC-SHA256 с токеном бота) проверяется на сервере.

Если email уже занят, соцаккаунт привязывается к существующему пользователю
(провайдер подтвердил адрес), иначе создаётся аккаунт без пароля — его можно
задать через «Забыли пароль?».

### Без `__init__.py`

`__init__.py` в модулях **не нужен** — проект может держать его только в
`app/__init__.py` (или нигде). Модуль — обычная папка с кодом:

```
app/core/subscribe/
├── module.py       # router = APIRouter(prefix="/subscribe")
├── settings.py     # from .settings import ...   — работает
└── service.py
```

Достаточно файла `module.py` (или `<имя-папки>.py`). Папки без кода модуля
(`utils/` с хелперами) просто не регистрируются — забытый файл не роняет старт.

Не создавайте в папке модуля `__init__.py` «на всякий случай»: пустой
`__init__.py` перехватывает пакет и у него нет `router`. Библиотека тогда
говорит об этом прямо: *remove orders/__init__.py*.

### Порядок маршрутов

FastAPI проверяет маршруты в порядке объявления. Статический путь, объявленный
после параметрического, недостижим:

```python
@router.get("/{order_id}")     # /orders/summary попадёт сюда
def one(order_id: int): ...

@router.get("/summary")        # никогда не вызовется
def summary(): ...
```

Библиотека предупреждает об этом при старте (`WARNING ... is shadowed by
/orders/{order_id}`) — объявляйте конкретные пути раньше общих.

### Что делать сразу после входа

```python
class IntranetLogin(AuthProvider):
    ...

    async def after_login(self, user, identity, session):
        # в той же транзакции, что и вход: не вышло — вход отменён
        await session.execute(
            text("update intranet_users set nc_id = :id where login = :login"),
            {"id": user.id, "login": identity.subject},
        )
```

`/auth/*` — маршруты библиотеки; свои эндпоинты модуля живут под собственным
префиксом (`/auth_sudpo/...`).

## Внешние базы данных (RAW SQL)

Собственные данные библиотеки (пользователи, сессии, навигатор, настройки) —
в основной базе `DATABASE_URL`. Модули могут работать с любым количеством
других баз: они объявляются по имени в `.env`, пароли нигде в коде не живут.

```dotenv
DATABASE_URL=sqlite+aiosqlite:///./app.db       # движок
DB_CRM_URL=mysql://robot:secret@10.0.0.5:3306/crm
DB_WMS_URL=postgresql://reader@10.0.0.7/warehouse
```

```python
from neurocad_dev.db.external import ExternalDb, external

@router.get("/orders")
async def orders(state: str = "new", db: ExternalDb = Depends(external("crm"))):
    rows = await db.fetch_all(
        "select id, total from orders where state = :state", {"state": state}
    )
    return rows                      # список словарей

@router.post("/orders/{order_id}/done")
async def done(order_id: int, db: ExternalDb = Depends(external("crm"))):
    await db.execute("update orders set state = 'done' where id = :id", {"id": order_id})
```

- `:name` одинаково для SQLite, MySQL и Postgres; для `asyncpg` библиотека сама
  переводит в `$1`.
- Схему чужой базы библиотека не создаёт и не меняет — только выполняет SQL.
- Опечатка в плейсхолдере даёт 422 с именем параметра, а не молча неверный запрос.
- Вне запроса (скрипты, фоновые задачи): `from neurocad_dev.db.external import db`
  и `await db("crm").fetch_all(...)`.

## Свои способы входа

Метод входа — это класс, который модуль регистрирует при импорте. Библиотека
находит его так же, как описание соцсети, и рисует на странице входа сам:

```python
# app/core/intranet/module.py
from fastapi import APIRouter

from neurocad_dev.back.auth.providers import AuthIdentity, AuthProvider, register_provider

router = APIRouter(prefix="/intranet")


class IntranetLogin(AuthProvider):
    name = "intranet"                      # адрес: /auth/providers/intranet/login
    title = "Корпоративный вход"
    description = "Логин и пароль домена"
    kind = "password"                      # форма; "oauth" — кнопка на внешнюю страницу
    fields = [
        {"name": "login", "label": "Доменный логин"},
        {"name": "password", "label": "Пароль", "type": "password"},
    ]

    async def authenticate(self, context, payload):
        ok = await check_domain(payload["login"], payload["password"])
        if not ok:
            return None                    # 401 на странице входа
        return AuthIdentity(
            subject=payload["login"],      # стабильный id в этом методе
            email=f"{payload['login']}@corp.ru",  # по e-mail найдётся готовый аккаунт
            display_name=payload["login"],
        )


register_provider(IntranetLogin())
```

Что делает библиотека за вас: сессию и cookie, привязку к пользователю
(`nc_identities`), роль, проверку блокировки, ограничение частоты попыток,
отображение метода на странице входа и отказ, когда `enabled()` вернул `False`
(например, не заданы настройки LDAP).

Только `authenticate` знает, *как* проверить личность: LDAP, SMS-код, QR,
подпись военного пропуска — библиотеке это не интересно.

## Навигатор: модули и карточки

Модуль — это **код** (папка в `/core/` модулей проекта). Карточка `nav` — его
**экземпляр**: у карточки свой конфиг, порядок, место в дереве, и **все данные
экземпляра хранятся под её `nav_id`**. У модуля нет собственного хранилища —
так два «Бэкапа» не перепутают каталоги.

Каталог устроен как файловый менеджер, и в нём **два типа** записей:

| Тип | Что делает |
|---|---|
| `folder` — **папка** | в неё входят; она держит другие папки и карточки, ничего не открывает |
| `card` — **карточка** | лист: открывает интерфейс своего модуля; внутрь неё ничего не положить |

- Открыта одна папка за раз; сверху крошки «Каталог / …», первой строкой
  списка — `..` для выхода. Новый элемент, созданный внутри папки, попадает
  именно в неё.
- Карточку переносят между папками: `PUT /nav/{id}/move` с
  `{"parent_id": 12}` или `{"parent_id": null}` (верхний уровень). Список
  целей — `GET /nav/folders?exclude={id}` (своя ветка в него не попадает).
- Удаление мягкое и вместе с поддеревом; корзина — `GET /nav/trash`,
  возврат — `POST /nav/{id}/restore`. Если папку удалили раньше, сначала
  возвращают её.


```
/core/<модуль>/        код: router, TITLE, VERSION
nc_modules             каталог модулей (синхронизируется из /core/, виден суперадмину)
nc_nav                 дерево карточек: владелец, родитель, модуль, config, порядок
nc_roles / nc_role_modules   роли и их права read/write на модули
```

Правила:

- **личное пространство** — дерево пользователя, менять может только он;
- **общее пространство** — суперадмин отмечает корневую карточку общей
  (`POST /nav/{id}/share`), и её видят все, кому роль разрешает модуль;
  для всех, кроме владельца, она только для просмотра;
- **гость** (запрос без сессии) видит только общее пространство, без
  переключателя и без права что-либо менять; роль у него — `guest`;
- карточку без модуля (ссылка) видно всегда, карточку модуля — только если
  в роли есть право на этот модуль (нет права — нет доступа);
- удаление всегда мягкое: удалённые карточки лежат в корзине (`GET /nav/trash`),
  `POST /nav/{id}/restore` возвращает карточку вместе с подветвью, удалённой
  тем же действием;
- права ролей настраиваются на экране **Роли** (`/admin/roles`): переключатели
  чтения/записи по каждому модулю, создание и удаление ролей; любую роль можно
  выдать пользователю в разделе «Пользователи».

### Экран модуля

Положите экран рядом с кодом модуля — он попадёт в сборку сам, перечислять
ничего не нужно:

```
app/core/subscribe/
├── module.py                     # router
└── front/entry.tsx               # экран
```

```tsx
// app/core/subscribe/front/entry.tsx
import { Button, Card, CardBody, call, defineModule, useAsync } from "@neurocad/module-entry";

function SubscribeScreen({ navId }: { navId: number }) {
  const { data } = useAsync(() => call("GET", `/subscribe/${navId}/lists`), [navId]);
  return (
    <Card>
      <CardBody>
        <div>Карточка #{navId}</div>
        <Button variant="primary">Отправить</Button>
      </CardBody>
    </Card>
  );
}

export default defineModule({
  name: "subscribe",
  pages: { "/core/subscribe/:navId": SubscribeScreen },
});
```

Чтобы проект собирал такой фронт (один раз):

```bash
neurocad-dev frontend          # создаёт front/ с конфигом под установленную библиотеку
cd front && npm install && npm run build
```

```python
# main.py
app = create_app(auto_discover="app.core", frontend="ui_dist")
```

`front/src/main.tsx` — три строки: `startApp()` из `@neurocad/app`. Исходники
библиотеки при этом не копируются, только импортируются.

### Модуль отдельным проектом

Если у модуля свой репозиторий и свой `vite build`, бандл вызывает
`installModule({ name, pages })` и раздаётся библиотекой по `/ui/<name>.js`:
SPA читает список из `/auth/config` и подгружает его при старте.

## Ваши модули рядом со встроенными

Модуль — это папка в `app/core/`; `__init__.py` в ней не обязателен (см.
«Без `__init__.py`» ниже). Классическая форма, пакет экспортирует `router`:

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

## Настройки: админка и `.env`

Сохранённое в админке лежит в `nc_settings` и важнее `.env`; секреты
шифруются ключом, выведенным из `SECRET_KEY`, и наружу не отдаются (только
«задано / не задано»). «Сбросить» у поля возвращает значение из `.env`.

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `SECRET_KEY` | — (генерируется, но сессии не выживут рестарт) | подпись JWT |
| `DATABASE_URL` | `sqlite+aiosqlite:///./app.db` | база |
| `APP_TITLE`, `ENV` | `neurocad-dev`, `dev` | стартовое название сайта и окружение; название меняется в «Настройках» (`app.title`) |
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
| `BASE_URL` | — | публичный адрес сайта, напр. `https://mysite.ru` |
| `YANDEX_LOGIN_ENABLED` + `YANDEX_CLIENT_ID` / `_SECRET` | `false` | Яндекс |
| `VK_LOGIN_ENABLED` + `VK_CLIENT_ID` / `_SECRET` | `false` | VK ID |
| `SBER_LOGIN_ENABLED` + `SBER_CLIENT_ID` / `_SECRET` | `false` | Сбер ID |
| `MAIL_LOGIN_ENABLED` + `MAIL_CLIENT_ID` / `_SECRET` | `false` | Mail.ru |
| `MAX_LOGIN_ENABLED` + `MAX_CLIENT_ID` / `_SECRET` | `false` | MAX (токен бота) |

Полный шаблон — [`.env.example`](.env.example).

## Модули: свой блок настроек, версия, зависимости

Модуль может сам объявить настройки, версию и соседей — без правки оболочки.

```python
# app/core/mail/module.py
TITLE = "Почта"
UI_PATH = "/mail"
MENU_SCREEN = True

SETTINGS = [
    {"key": "imap_host", "label": "IMAP-сервер", "type": "str", "default": ""},
    {"key": "imap_port", "label": "Порт", "type": "int", "default": 993},
    {"key": "password", "label": "Пароль", "type": "str", "secret": True},
]
OPTIONAL = ["satellites"]      # необязательные соседи (aai_core.optional)
REQUIRES = ["coder"]          # обязательные: без них create_app упадёт с понятной ошибкой
```

Что даёт `SETTINGS`:
- единый API `GET/PATCH /api/<module>/settings`, `DELETE /api/<module>/settings/<key>`;
- значения — в `nc_settings` под ключами `module.<module>.*`, секреты зашифрованы;
- в `/api/menu` отдаётся `has_settings`, и на экране модуля внизу сайдбара
  появляется шестерёнка «Настройки» → экран `/module/<name>/settings`;
- модуль читает свои значения: `get_module_settings(session, "<name>", SECRET_KEY)`.

Версия модуля — `version` в `package.json` рядом с `module.py` (там же `VERSION`
в `module.py`); релиз — git-тег `v<version>`:

```bash
neurocad-dev module version mail            # показать версию
neurocad-dev module version mail --set 0.2.0  # package.json + module.py + git tag v0.2.0
neurocad-dev module check orders            # имя свободно?
neurocad-dev module list                    # модули из реестра (версия, source)
neurocad-dev module info mail               # карточка из реестра
```

Реестр имён — `neurocad-dev/neurocad-modules-registry`: запись `modules/<name>.json`
с `source` (репозиторий модуля), `version`, `requires`/`optional`. Модули в проекте —
git submodule в `app/core/<name>` (свой приватный репозиторий — свой submodule).

## Расширение и замена компонентов ядра (back + UI)

Модуль может не только дополнять ядро, но и **заменить** любой его компонент —
без правки библиотеки. Три уровня:

### 1. Контракты сервисов (`neurocad_dev.core.contracts`)

Ядро берёт реализации сервисов из реестра контрактов; модуль регистрирует свою
фабрику (обычно — наследник штатного класса):

```python
# app/core/my_users/module.py
from neurocad_dev.back.admin.service import AdminService
from neurocad_dev.core import contracts

class MyAdminService(AdminService):
    async def list_users(self, **kw):
        ...  # своя логика

contracts.register("admin_service", lambda manager, session, nav_id=0: MyAdminService(manager.settings, session, nav_id), owner="my_users")
```

Штатные контракты: `auth_service` (вход/сессии/регистрация/пароль),
`admin_service` (пользователи), `role_service` (роли), `nav_service` (навигатор),
`mailer` (письма), `captcha`, `llm` (`resolve_llm`). Два модуля не могут заменить
один контракт — ошибка старта. Что заменено: `app.state.replaced_contracts`,
`contracts.describe()`.

### 2. Наборы роутов ядра (`REPLACES = ["routes:<имя>"]`)

Модуль объявляет в `module.py`, какой набор эндпоинтов ядра он ЗАМЕНЯЕТ, и
приносит свой роутер с теми же путями:

```python
# app/core/my_users/module.py
REPLACES = ["routes:admin"]      # вместо /admin/* (пользователи, настройки, статистика)
router = APIRouter(prefix="/admin", tags=["admin"])   # свои /admin/*
```

Имена: `auth` (`/auth/*`), `nav` (`/nav/*`), `profile` (`/profile/*`),
`admin` (`/admin/*`), `blog` (`/blog/*`), `htmltemplate`, `webapp` (`/webapp/*`),
`catalog`, `starter`, `chat` (`/chat/*`). Core-набор с заменённым именем не
включается; двойная замена — ошибка старта; что заменено — `app.state.replaced_routes`.

### 3. UI: замены страниц и меню (`defineModule`)

```tsx
// app/core/my_users/front/entry.tsx
import { defineModule } from "@neurocad/module-entry";
import { MyUsersPage } from "./ui";

defineModule({
  name: "my_users",
  title: "Пользователи (мои)",
  pages: { "/core/webapp/:navId/users": MyUsersPage },   // экран на пути ядра
  replaces: ["/core/webapp/:navId/users"],               // заменяем штатный экран «Пользователи»
  menu: {
    items: { users: { title: "Клиенты" } },              // переименовать пункт меню
    add: [{ key: "my_section", title: "Мои разделы", path: "/my", icon: "grid", after: "users" }],
  },
});
```

- `replaces` — пути-шаблоны страниц ядра (`/login`, `/register`, `/modules`,
  `/core/webapp/:navId/users|roles|settings|auth|mail|llm|chat|legal|domains|profile|overview`,
  `/legal/:doc`, `/`). Обёртки (`RequireAuth`, `GuestOnly`, `Layout`) сохраняются —
  модуль получает `{navId, params}`.
- `menu.items` — переименовать/перенаправить пункт меню приложения (ключи:
  `navigator, overview, users, roles, auth, modules, mail, llm, chat, legal, domains`);
  `menu.add` — добавить свой пункт (`after` — после ключа).
- `registry().pageOverrides()` / `registry().menu()` — что заменено (диагностика).

Кто заменяет что — видно в логе старта (`core routes 'admin' replaced by module …`,
`contract 'auth_service' replaced by module …`, `contracts replaced: …`).

## Миграции

```bash
neurocad-dev migrate                     # alembic upgrade head
neurocad-dev revision -m "add invoices"  # автогенерация в alembic/versions/<год>/<месяц>/<день>/
neurocad-dev downgrade -1
neurocad-dev check                       # база и текущая ревизия
```

При первой команде в проекте создаются `alembic.ini` и `alembic/env.py`.
Миграции работают синхронным драйвером: для PostgreSQL/MySQL поставьте
`pip install "neurocad-dev[db]"` (`psycopg2-binary` / `pymysql`). Ревизии
проекта лежат в его `alembic/versions/…` и продолжают историю библиотеки
(таблица `nc_alembic_version`). `create_app(migrate=True)` отдаёт схему
Alembic и только предупреждает, если база отстаёт от `head`.

Без SMTP регистрация продолжится без письма-подтверждения, а интерфейс честно
об этом сообщит.

## Примитивы (для своего кода)

| Что | Где |
| --- | --- |
| `App`, `Module`, `Settings`, `create_app` | `neurocad_dev` (корень) |
| `Database` — SQLite / PostgreSQL / MySQL одним объектом | `neurocad_dev.db.database` |
| `Base`, `TimestampMixin` | `neurocad_dev.db.base` |
| `discover_modules("app.core")` | `neurocad_dev.core.discovery` |
| `NavService`, `Viewer`, `RoleService` | `neurocad_dev.back.nav` |
| `AppError`, `NotFoundError`, `register_exception_handlers` | `neurocad_dev.core.errors` |
| `BearerAuth(secret).require` / `.optional` | `neurocad_dev.core.dependencies` |
| `setup_cors`, `get_lifespan`, `hash_password`, `Crypto`, `Client` | `neurocad_dev.utils.*` |

Пакет полностью типизирован (`py.typed`).

## Как устроено

```
neurocad_dev/
├── back/               create_app, AuthManager, сервисы и роутеры
│   ├── auth/           User/Profile/Session/Identity, сервис, /auth/*
│   ├── social/         Яндекс, VK ID, Сбер ID, Mail.ru, MAX + настройки в БД
│   ├── admin/          /admin/* — пользователи, статистика, настройки
│   ├── nav/            каталог модулей, дерево карточек, роли и права
│   ├── profile/        /profile, привязка и отвязка соцсетей
│   ├── captcha/        math / yandex / cloudflare
│   ├── mail/           SMTP и письма (вёрстка в коде)
│   └── security/       scrypt, JWT
├── front/              React + TS исходники и собранный dist/ (входит в wheel)
├── alembic/            ревизия встроенной схемы
├── cli.py              neurocad-dev migrate / revision / downgrade / check
├── migrations.py       Alembic без ручной настройки проекта
├── core/               App, Module, discovery, errors, BearerAuth
├── db/                 Database: sqlite / postgresql / mysql
└── utils/              settings, cors, lifespan, logging, crypto
```

### Разработка пакета

```bash
python -m venv .venv-dev && .venv-dev/bin/pip install -e ".[dev,db]"
./scripts/build_frontend.sh              # собрать UI в neurocad_dev/front/dist
.venv-dev/bin/python scripts/smoke_auth.py
.venv-dev/bin/python scripts/smoke_social.py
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
- соцвход: одноразовый `state` в БД (10 минут), PKCE для VK ID, `nonce` в
  `id_token`, подпись MAX `initData`, белый список email/доменов;
- секреты в БД шифруются и не возвращаются через API; возврат после входа —
  только на внутренние пути;
- лимиты на вход и письма; никакой склейки SQL — только SQLAlchemy.

Для продакшена: HTTPS + `AUTH_COOKIE_SECURE=true` (и `https://` в `BASE_URL`),
обратный прокси с `X-Forwarded-For`, регулярный бэкап базы и `neurocad-dev
migrate` в деплое.

## Пример на примитивах

[`examples/main.py`](examples/main.py) — минимальное приложение без встроенной
админки (модуль, JWT, ошибки, БД):

```bash
uvicorn examples.main:app --reload
curl localhost:8000/health              # {"ok":true}
```

## Публикация

Перед тегом: перенесите раздел `Unreleased` из CHANGELOG.md в новую версию и
добавьте заметки в RELEASE_NOTES.md.

GitHub Actions через **Trusted Publishing** (OIDC, без токенов): настроить
publisher'ов на TestPyPI/PyPI (`aleksmir-dev/neurocad-dev`, workflow
`release.yml`, environments `testpypi` / `pypi`) и запустить тег:

```bash
git tag v0.3.0 && git push origin v0.3.0
```

## Версионирование и история

Semver с первого дня. В `0.x` API может меняться; `1.0.0` — обещание
стабильности. Версия хранится в `neurocad_dev/version.py`, `pyproject.toml` и
git-теге.

- [CHANGELOG.md](CHANGELOG.md) — все изменения по версиям (Keep a Changelog);
- [RELEASE_NOTES.md](RELEASE_NOTES.md) — короткие заметки о выпусках для GitHub.

## Лицензия

Лицензия — см. [LICENSE](LICENSE): каркас приложения — MIT; провайдерство приложений — коммерческая (см. Часть II).
