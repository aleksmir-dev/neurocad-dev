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
from fastapi.middleware.cors import CORSMiddleware

from neurocad_dev import Module, create_app

router = APIRouter()


@router.get("/hello/{name}")
def hello(name: str) -> dict[str, str]:
    return {"hello": name}


users = Module(name="users", router=router, prefix="/users")

app = create_app(title="My API", version="1.0.0")
app.include_module(users)

app.add_middleware(CORSMiddleware, allow_origins=["*"])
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
| `neurocad_dev.utils.logging` | `setup_logging()`, `get_logger(name)` |
| `neurocad_dev.db.base` | `Base`, `TimestampMixin` (SQLAlchemy 2.0) |
| `neurocad_dev.db.session` | `engine`, `SessionLocal`, `get_session` (FastAPI dependency), `DB` |

Пакет полностью типизирован (`py.typed`).

### Настройки

```python
from neurocad_dev import Settings


class MySettings(Settings):
    db_url: str = "sqlite:///./app.db"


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

### БД

```python
from sqlalchemy.orm import Mapped, mapped_column

# engine создаётся из DATABASE_URL (по умолчанию sqlite:///./app.db)
from neurocad_dev.db.base import Base, TimestampMixin
from neurocad_dev.db.session import DB


class User(TimestampMixin, Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)


@router.get("/users")
def list_users(db: DB):
    return db.query(User).all()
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
