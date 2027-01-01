# Модули и навигатор

!lead Модуль — это **код** (папка в `app/core/` проекта). Карточка навигатора — его **экземпляр**: у карточки свой конфиг, порядок и место в дереве. Все данные экземпляра хранятся под её `nav_id`.

## Что такое модуль

```
app/core/subscribe/
├── module.py       # router = APIRouter(prefix="/subscribe"), TITLE, VERSION
├── settings.py     # свои настройки (по желанию)
├── service.py
├── knowledge.md    # необязательный файл для базы знаний
└── front/entry.tsx # экран модуля (по желанию)
```

Модуль — обычная папка с `module.py` (или `<имя-папки>.py`); `__init__.py` **не нужен** (пустой `__init__.py` перехватывает пакет — библиотека скажет *remove orders/__init__.py*). Папки без кода модуля (`utils/` с хелперами) просто не регистрируются. Порядок регистрации — алфавитный; префикс API модуль задаёт сам в `APIRouter(prefix=...)`.

Объявите `router` (FastAPI `APIRouter`), `TITLE`, `VERSION` и (по желанию) `DESCRIPTION`, `ICON`, `UI_PATH`, `MENU_SCREEN`, `MENU`, `SETTINGS`:

```python
# app/core/subscribe/module.py
from fastapi import APIRouter

TITLE = "Подписки"
VERSION = "0.1.0"
DESCRIPTION = "Подписки пользователей"
UI_PATH = "/subscribe"

router = APIRouter(prefix="/subscribe", tags=["subscribe"])

@router.get("/{nav_id}/lists")
async def lists(nav_id: int):
    return {"nav_id": nav_id, "items": []}
```

Ручное подключение без `auto_discover`:

```python
from neurocad_dev import Module

app.include_module(Module(name="subscribe", router=subscribe_router))
```

### Порядок маршрутов

FastAPI проверяет маршруты в порядке объявления — статический путь после параметрического недостижим. Библиотека предупреждает об этом при старте — например, `module subscribe: route GET /subscribe/lists is shadowed by /subscribe/{nav_id} declared earlier — declare the static route first`: объявляйте конкретные пути раньше общих.

## Навигатор: папки и карточки

Каталог устроен как файловый менеджер, и в нём **два типа** записей:

| Тип | Что делает |
| --- | --- |
| `folder` — папка | в неё входят; держит другие папки и карточки, ничего не открывает |
| `card` — карточка | лист: открывает интерфейс своего модуля; внутрь неё ничего не положить |

- Открыта одна папка за раз; сверху крошки «Каталог / …», первой строкой — `..` для выхода.
- Перенос карточки: `PUT /api/nav/{id}/move` с `{"parent_id": 12}` или `{"parent_id": null}`. Список целей — `GET /api/nav/folders?exclude={id}`.
- Удаление мягкое и вместе с поддеревом: корзина — `GET /api/nav/trash`, возврат — `POST /api/nav/{id}/restore`.
- Порядок среди соседей — `POST /api/nav/{id}/reorder` (`{"direction": "up"}` / `"down"`).

Таблицы: `nc_modules` (каталог модулей из `app/core/`), `nc_nav` (дерево карточек), `nc_roles` / `nc_role_modules` (роли и права read/write на модули), `nc_nav_roles` (доступ роли к конкретной карточке).

### Правила доступа

- **личное пространство** (`space=personal`) — дерево пользователя, менять может только он;
- **общее пространство** (`space=shared`) — карточки, открытые ролям; видны всем, кому роль разрешает модуль, но менять их может только владелец;
- **гость** (запрос без сессии) видит только общее пространство; роль у него — `guest`;
- карточку без модуля (ссылку) видно всегда; карточку модуля — только если в роли есть право на модуль;
- права ролей настраиваются на экране **Роли** (`/core/webapp/<navId>/roles`), доступ к конкретной карточке — `GET/PUT /api/nav/{id}/roles`, `DELETE /api/nav/{id}/roles/{role_code}`.

## Экран модуля

Положите экран рядом с кодом модуля — он попадёт в сборку сам:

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

Сборка:

```bash
neurocad-dev frontend          # создаёт front/ с конфигом под установленную библиотеку
cd front && npm install && npm run build
```

Модуль может **заменить** экран или пункт меню ядра через `replaces` / `menu` в `defineModule` — например, `replaces: ["/core/webapp/:navId/users"]` подменяет штатный экран «Пользователи».

## Настройки модуля (`SETTINGS`)

Модуль может сам объявить блок настроек — без правки оболочки:

```python
# app/core/mail/module.py
SETTINGS = [
    {"key": "imap_host", "label": "IMAP-сервер", "type": "str", "default": ""},
    {"key": "imap_port", "label": "Порт", "type": "int", "default": 993},
    {"key": "password", "label": "Пароль", "type": "str", "secret": True},
]
```

Что это даёт:

- единый API `GET/PATCH /api/<module>/settings`, `DELETE /api/<module>/settings/<key>`;
- значения — в `nc_settings` под ключами `module.<module>.*`, секреты зашифрованы;
- в `/api/menu` отдаётся `has_settings`, а на экране модуля в сайдбаре появляется шестерёнка «Настройки» (`/module/<name>/settings`);
- модуль читает значения: `get_module_settings(session, "<name>", SECRET_KEY)`.

Можно объявить `REQUIRES = ["<модуль>"]` — без обязательных соседей `create_app` упадёт с понятной ошибкой.

## Данные экземпляра модуля

Данные экземпляра хранятся в таблицах с префиксом `nav_id` — `nc_e<nav_id>_<name>` (`neurocad_dev.back.elements`: `ElementTable`, `ensure_tables`, `select_rows`, `execute_element`, `drop_element`). Это гарантирует, что два «Бэкапа» не перепутают каталоги.

```python
from neurocad_dev.back.elements import ElementTable, ensure_tables, select_rows

TABLES = [ElementTable("lists", "id TEXT PRIMARY KEY, title TEXT")]
await ensure_tables(session, nav_id, TABLES)
rows = await select_rows(session, nav_id, "lists")
```

## Версия модуля и реестр имён

```bash
neurocad-dev module version mail              # показать версию
neurocad-dev module version mail --set 0.2.0  # package.json + module.py (+ git-тег, если папка модуля — отдельный репозиторий)
neurocad-dev module check orders              # имя свободно?
neurocad-dev module list                      # модули из реестра (версия, source)
neurocad-dev module info mail                 # карточка из реестра
```

Имя модуля должно быть свободно в реестре `neurocad-dev/neurocad-modules-registry` (`modules/<name>.json` с `source`, `version`, `requires`/`optional`). В проекте модуль живёт в `app/core/<name>` (если у него свой репозиторий — как git submodule).

## Расширение и замена компонентов ядра

- **контракты сервисов** (`neurocad_dev.core.contracts`): `register("auth_service", factory)` — подменить `auth_service`, `admin_service`, `role_service`, `nav_service`, `mailer`, `captcha`, `llm`; два модуля не могут заменить одно имя — ошибка старта;
- **наборы роутов**: `REPLACES = ["routes:admin"]` в `module.py` — вместо `/api/admin/*`; имена: `auth` (`/api/auth/*`), `nav` (`/api/nav/*`), `profile` (`/api/profile/*`), `admin` (`/api/admin/*`), `blog` (`/api/blog/*`), `htmltemplate` (`/api/htmltemplate/*`), `webapp` (`/api/webapp/*`), `catalog` (`/api/catalog/*`), `starter` (`/api/menu` и адаптеры форм), `chat` (`/api/chat/*`, только при `starter=True`);
- **UI**: `replaces` и `menu` в `defineModule` (см. выше).

## Внешние базы данных (RAW SQL)

Собственные данные библиотеки — в основной базе `DATABASE_URL`. Модули могут работать с другими базами: объявляются по имени в `.env` (`DB_<NAME>_URL`), доступ — `Depends(external("<name>"))`:

```python
from neurocad_dev.db.external import ExternalDb, external

@router.get("/orders")
async def orders(db: ExternalDb = Depends(external("crm"))):
    return await db.fetch_all("select id, total from orders where state = :state", {"state": "new"})
```

Плейсхолдер `:name` одинаков для SQLite/MySQL/Postgres (для asyncpg библиотека сама переводит в `$1`), схему чужой базы библиотека не меняет.

## Дальше

- [Вход, аккаунты и соцсети]({{base:auth}})
- [Админка и настройки]({{base:admin}})
- [Встроенный чат и база знаний]({{base:chat}})
