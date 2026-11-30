# neurocad-dev

Тонкий каркас поверх [FastAPI](https://fastapi.tiangolo.com) для сборки модульных приложений.

```bash
pip install neurocad-dev
```

```python
from neurocad_dev import create_app, Module
```

## Быстрый старт

```python
from fastapi import APIRouter

from neurocad_dev import Module, create_app
from neurocad_dev.utils.cors import setup_cors

router = APIRouter()


@router.get("/hello/{name}")
async def hello(name: str) -> dict[str, str]:
    return {"hello": name}


users = Module(name="users", router=router, prefix="/users")

app = create_app(title="My API", version="1.0.0")
app.include_module(users)

setup_cors(app, host="127.0.0.1")  # на localhost middleware не добавляется
app.get("/health")(lambda: {"ok": True})
```

Полный пример — в [`examples/main.py`](examples/main.py):

```bash
uvicorn examples.main:app --reload
curl localhost:8000/health              # {"ok":true}
curl localhost:8000/users/hello/Alice   # {"hello":"Alice"}
```

## Что внутри

| Модуль | Назначение |
| --- | --- |
| `neurocad_dev.App` | подкласс `FastAPI`; `include_module()`, свойство `modules` |
| `neurocad_dev.Module` | `@dataclass`: `name`, `router`, `prefix=""` |
| `neurocad_dev.create_app` | обёртка `create_app(**kwargs) -> App` |
| `neurocad_dev.Settings` | база на `pydantic-settings` (`.env`, `env="dev"`, `secret_key`) |
| `neurocad_dev.utils.security` | `hash_password` / `verify_password` (scrypt), JWT на PyJWT |
| `neurocad_dev.utils.crypto` | `Crypto` — обратимое шифрование Fernet (ключи в БД) |
| `neurocad_dev.utils.cors` | `setup_cors(app, host)` — на localhost CORS выключен |
| `neurocad_dev.utils.lifespan` | `get_lifespan(startup, shutdown)` — фабрика lifespan |
| `neurocad_dev.utils.testing` | `Client` — httpx-клиент с bearer-токеном для тестов |
| `neurocad_dev.utils.logging` | `setup_logging()`, `get_logger(name)` — stdlib → journald, без файлов |
| `neurocad_dev.db.base` | `Base`, `TimestampMixin` (SQLAlchemy 2.0) |
| `neurocad_dev.db.session` | **async**: `engine`, `SessionLocal`, `get_session`, `DB` |
| `neurocad_dev.db.sqlite` | `apply_sqlite_pragmas` (WAL, busy_timeout, FK), `make_session_factory`, `ping` |
| `neurocad_dev.db.mysql` | `init_mysql(url)`, `close_mysql()`, `get_db_mysql` — asyncmy, ленивая инициализация |
| `neurocad_dev.core.template` | `Template`, `TemplateFile` — описание шаблона проекта |
| `neurocad_dev.utils.template_render` | `load_template`, `render_template`, `render_package_template` |
| `neurocad_dev.cli` | `neurocad-dev init` — CLI-генератор проекта |

Пакет полностью типизирован (`py.typed`) и поставляет шаблон проекта внутри wheel.

## Генератор проекта

```bash
neurocad-dev --version
neurocad-dev templates                     # список шаблонов
neurocad-dev init my_app                   # -> ./my_app
neurocad-dev init my_app --title "My App" --host app.example.com
```

Раскладывает каркас из Части 2 ТЗ: `back/` (FastAPI + `app/utils/routes.py`
с автодискавери `app/core/*`), `front/` (React + Vite + TS, `src/core/*`
зеркалит `back/app/core/*`), `deploy/` (systemd, nginx, deploy/migrate/backup),
`Makefile`, `.env.example`, `README.md`.

Правила шаблона:

* `{{ project_name }}`, `{{ project_title }}`, `{{ project_host }}`,
  `{{ app_module }}` подставляются в пути и в содержимое;
* `*.ts`, `*.tsx`, `*.js` **не** рендерятся (JSX-скобки и `${}` в шаблонных
  строках не трогаются);
* dotfiles в шаблоне хранятся как `__dot__gitignore` / `__dot__env.example`
  (renderer возвращает настоящие имена);
* `__pycache__`, `node_modules`, `.venv`, `dist` в шаблон никогда не попадают.

Дальше — обычный цикл:

```bash
cd my_app
cp back/.env.example back/.env          # SECRET_KEY
make install
make dev-back                           # http://127.0.0.1:8000/docs
make dev-front                          # http://127.0.0.1:5173
make types                              # types.ts из OpenAPI (бэк должен быть запущен)
make test
```

### Настройки

```python
from neurocad_dev import Settings


class MySettings(Settings):
    app_host: str = "127.0.0.1"
    database_url: str = "sqlite+aiosqlite:///./app.db"

settings = MySettings()  # читает .env, лишние переменные игнорируются
```

### Пароли и JWT

```python
from neurocad_dev.utils.security import (
    create_access_token,
    create_token,
    decode_access_token,
    decode_token,
    hash_password,
    verify_password,
)

hashed = hash_password("secret")          # scrypt$<salt>$<hash>
assert verify_password("secret", hashed)

token = create_access_token("user-42", settings.secret_key, expires_in=3600)
claims = decode_access_token(token, settings.secret_key)

refresh = create_token("user-42", settings.secret_key, token_type="refresh")
decode_token(refresh, settings.secret_key, token_type="refresh")
```

### БД (async)

```python
from sqlalchemy import select
from sqlalchemy.orm import Mapped, mapped_column

# engine создаётся из DATABASE_URL (по умолчанию sqlite+aiosqlite:///./app.db)
# MySQL: DATABASE_URL=mysql+asyncmy://user:pass@host:3306/db
from neurocad_dev.db.base import Base, TimestampMixin
from neurocad_dev.db.session import DB


class User(TimestampMixin, Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)


@router.get("/users")
async def list_users(db: DB):
    return (await db.execute(select(User))).scalars().all()
```

MySQL-движок создаётся лениво и проверяется при старте:

```python
from neurocad_dev.db.mysql import close_mysql, init_mysql
from neurocad_dev.utils.lifespan import get_lifespan


async def startup(app) -> None:
    if settings.database_url:
        await init_mysql(settings.database_url)


async def shutdown(app) -> None:
    await close_mysql()
```

### CORS

```python
from neurocad_dev.utils.cors import setup_cors

setup_cors(app, host=settings.app_host)  # 127.0.0.1/localhost → ничего не добавляет
```

### Шифрование секретов

```python
from neurocad_dev.utils.crypto import Crypto, generate_key

key = generate_key()                       # в .env: NEUROCAD_SECRET_KEY=...
crypto = Crypto(settings.neurocad_secret_key)
token = crypto.encrypt("sk-...")           # хранить в БД
assert crypto.decrypt(token) == "sk-..."
```

### Тестирование живого инстанса

```python
from neurocad_dev.utils.testing import Client

client = Client("http://127.0.0.1:8000")
client.login("/auth/login", username="admin", password="secret")
client.get("/health").raise_for_status()
```

### Логирование

stdout/stderr, без файлов — на проде journald забирает их сам:

```bash
journalctl -u project-backend -f
```

## Принципы

- Не пишем свой роутер/DI/валидацию поверх FastAPI — используем то, что даёт FastAPI.
- `App` — именно подкласс `FastAPI`, а не обёртка: всё, что умеет `FastAPI`, работает напрямую.
- `Module` — не роутер, а описание «имя + `APIRouter` + префикс».
- Единственный `__init__.py` — в корне пакета, и он только реэкспортирует. Никаких side effects при импорте
  (подмодули вроде `utils.security` и `db.session` импортируются явно).

## Разработка

```bash
git clone https://github.com/aleksmir-dev/neurocad-dev
cd neurocad-dev
python -m venv .venv && source .venv/bin/activate
pip install -e .
uvicorn examples.main:app --reload

python -m build
unzip -l dist/*.whl | grep py.typed   # маркер типизации обязан быть в wheel
twine check dist/*
```

## Публикация

Публикация выполняется GitHub Actions через **Trusted Publishing** (OIDC, без токенов).

1. Настроить trusted publishers на [TestPyPI](https://test.pypi.org/manage/account/publishing/)
   и [PyPI](https://pypi.org/manage/account/publishing/):
   - owner: `aleksmir-dev`, repository: `neurocad-dev`
   - workflow: `release.yml`, environment: `testpypi` / `pypi`
2. Создать на GitHub environments `testpypi` и `pypi`.
3. Запустить публикацию:

   ```bash
   git tag v0.1.0
   git push origin v0.1.0
   ```

Джоба `build` собирает sdist + wheel и проверяет наличие `py.typed`, затем тот же артефакт
уходит сначала на TestPyPI, а после создания GitHub Release — на PyPI.

## Версионирование

Semver с первого дня. В `0.x` API может меняться; `1.0.0` — обещание стабильности.
Версия хранится в `neurocad_dev/version.py`, `pyproject.toml` и git-теге.

## Лицензия

MIT — см. [LICENSE](LICENSE).
