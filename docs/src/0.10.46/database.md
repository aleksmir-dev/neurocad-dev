# База данных и миграции

!lead Одна переменная окружения `DATABASE_URL` поддерживает SQLite, PostgreSQL и MySQL. Для продакшена схемой управляет Alembic: `neurocad-dev migrate`.

## Поддерживаемые базы

| URL | Драйвер | Примечание |
| --- | --- | --- |
| `sqlite+aiosqlite:///./app.db` | SQLite (WAL) | по умолчанию; хорошо для разработки и небольших сайтов |
| `postgresql+asyncpg://user:pass@host:5432/db` | PostgreSQL | `pip install "neurocad-dev[db]"` |
| `mysql+asyncmy://user:pass@host:3306/db` | MySQL / MariaDB | `pip install "neurocad-dev[db]"` |

## Два режима схемы

- **Автосоздание** (по умолчанию, `create_app(migrate=False)`): при старте `create_all` создаёт недостающие таблицы — удобно для разработки и прототипов.
- **Alembic** (`create_app(migrate=True)`): схемой владеет Alembic; при отставании базы от `head` библиотека только предупреждает. Используйте на бою.

```python
from neurocad_dev.back import create_app

app = create_app(migrate=True)
```

## Команды

```bash
neurocad-dev migrate                     # alembic upgrade head
neurocad-dev revision -m "add invoices"  # автогенерация в alembic/versions/<год>/<месяц>/<день>/
neurocad-dev downgrade -1
neurocad-dev check                       # база и текущая ревизия
```

При первой команде в проекте создаются `alembic.ini` и `alembic/env.py`. Ревизии проекта лежат в его `alembic/versions/…` и продолжают историю библиотеки (таблица `nc_alembic_version`; в библиотеке сейчас 14 ревизий — от начальной схемы до `user_home_path`).

Миграции работают синхронным драйвером: для PostgreSQL/MySQL поставьте `pip install "neurocad-dev[db]"` (`psycopg2-binary` / `pymysql`).

## Внешние базы данных (RAW SQL)

Собственные данные библиотеки (пользователи, сессии, навигатор, настройки) — в основной базе `DATABASE_URL`. Модули могут работать с любым количеством других баз: они объявляются по имени в `.env` (`DB_<NAME>_URL`), пароли нигде в коде не живут, а доступ — через `Depends(external("<name>"))`:

```python
from neurocad_dev.db.external import ExternalDb, external

@router.get("/orders")
async def orders(db: ExternalDb = Depends(external("crm"))):
    return await db.fetch_all("select id, total from orders where state = :state", {"state": "new"})
```

- `:name` одинаков для SQLite/MySQL/Postgres (для asyncpg библиотека сама переводит в `$1`);
- схему чужой базы библиотека не создаёт и не меняет — только выполняет SQL;
- вне запроса (скрипты, фоновые задачи): `from neurocad_dev.db.external import db` и `await db("crm").fetch_all(...)`.

## Данные экземпляра модуля

Таблицы экземпляра модуля получают префикс `nav_id` — `nc_e<nav_id>_<name>` (`neurocad_dev.back.elements`: `ElementTable`, `ensure_tables`, `select_rows`, `execute_element`, `drop_element`). См. [Модули и навигатор]({{base:modules}}).

## Дальше

- [Быстрый старт]({{base:quickstart}})
- [Модули и навигатор]({{base:modules}})
