# neurocad_dev/db/external.py

"""External databases for modules: any number of them, raw SQL only.

The library's own data (users, sessions, nav, settings) lives in the main
database — ``DATABASE_URL``. Modules often must talk to *other* databases that
belong to somebody else: an ERP on MySQL, a warehouse on Postgres. Those are
declared next to the main one in ``.env``::

    DATABASE_URL=sqlite+aiosqlite:///./app.db      # the engine's own data
    DB_CRM_URL=mysql+asyncmy://robot:secret@10.0.0.5:3306/crm
    DB_WMS_URL=postgresql+asyncpg://reader@10.0.0.7/warehouse

    # or write the plain URL — the driver is picked for you:
    DB_WMS_URL=postgresql://reader@10.0.0.7/warehouse

A module then asks for the database by name, as a FastAPI dependency; the
connection is opened for the request and released when it ends::

    from neurocad_dev.db.external import external

    @router.get("/orders")
    async def orders(db: ExternalDb = Depends(external("crm"))):
        rows = await db.fetch_all("select id, total from orders where state = :state",
                                  {"state": "new"})
        return [dict(row) for row in rows]

    # one row, or None
    order = await db.fetch_one("select * from orders where id = :id", {"id": 7})

    # writes; `commit=True` runs them in one transaction
    await db.execute("update orders set state = :s where id = :id",
                     {"s": "done", "id": 7}, commit=True)

What the layer guarantees:

* **read-only by design for the schema** — it never creates, alters or migrates
  anything in an external database. It only runs the SQL it is given;
* **one parameter syntax** — ``:name`` everywhere. asyncpg wants ``$1``; the
  conversion is done here (outside string literals and comments), so the same
  module keeps working when the database behind a name changes;
* **no silent misuse** — an unknown name fails at request time with a clear
  message, a module cannot reach a database it did not name;
* **results as mappings** — rows come back as ``RowMapping``, usable as a dict
  for JSON responses, without leaking ORM entities of a foreign schema.

Scripts and background jobs skip FastAPI: ``ext.db("crm")`` gives the same
object outside a request, and ``close_external_databases()`` releases the pools
at shutdown (the application does it in its lifespan).
"""

from __future__ import annotations

import logging
import os
import re
from collections.abc import AsyncIterator, Callable, Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

from neurocad_dev.back.errors import AuthError, ValidationFailed
from sqlalchemy import Row, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, create_async_engine

from neurocad_dev.db.postgres import is_postgres_url, normalise_url

__all__ = [
    "ConfigurationError",
    "ExternalDb",
    "ExternalDatabases",
    "close_external_databases",
    "configure_external_databases",
    "declare_registry",
    "db",
    "declared_names",
    "external",
    "get_external_databases",
    "normalise_external_url",
    "reset_external_databases",
    "to_asyncpg_params",
]

logger = logging.getLogger("neurocad_dev.db.external")

class ConfigurationError(AuthError):
    """The application is misconfigured (an undeclared database name).

    An :class:`~neurocad_dev.back.errors.AuthError` on purpose: it becomes a
    clean HTTP 5xx with a readable message instead of a broken connection, and
    a dependency that raises it still closes its own resources properly.
    """

    status_code = 500
    code = "configuration_error"


#: ``DB_<NAME>_URL`` — a module's own database. ``DATABASE_URL`` is the engine's.
ENV_PATTERN = re.compile(r"^DB_([A-Z0-9_]+)_URL$")


def normalise_external_url(url: str) -> str:
    """Pick an async driver for a plain URL so ``.env`` stays human."""
    url = url.strip()
    if url.startswith(("mysql://", "mariadb://")):
        url = "mysql+asyncmy://" + url.split("://", 1)[1]
    return normalise_url(url)


def db_kind(url: str) -> str:
    if url.startswith("sqlite"):
        return "sqlite"
    if is_postgres_url(url):
        return "postgres"
    if url.startswith("mysql") or url.startswith("mariadb"):
        return "mysql"
    raise ValueError(f"unsupported database URL scheme: {url.split(':', 1)[0]}://")


def _read_env_file() -> dict[str, str]:
    """Values from the project's ``.env`` — the same file the app reads."""
    values: dict[str, str] = {}
    path = ".env"
    if not os.path.isfile(path):
        return values
    with open(path, encoding="utf-8") as fh:
        for raw in fh:
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            key = key.strip()
            if key.startswith("export "):
                key = key[7:].strip()
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            values[key] = value
    return values


def declared_names() -> dict[str, str]:
    """``{external name: url}`` from the environment and ``.env``.

    The environment wins over the file, exactly like the rest of the settings.
    """
    candidates = _read_env_file()
    candidates.update({k: v for k, v in os.environ.items() if ENV_PATTERN.match(k)})
    found: dict[str, str] = {}
    for key, value in candidates.items():
        match = ENV_PATTERN.match(key)
        if match and value.strip():
            found[match.group(1).lower()] = value.strip()
    return dict(sorted(found.items()))


# ---------------------------------------------------------------------------
# SQL parameter conversion for asyncpg
# ---------------------------------------------------------------------------

_COLON_NAME = re.compile(r":([A-Za-z_][A-Za-z0-9_]*)")


def _rewrite(sql: str, render: Callable[[str, int], str]) -> tuple[str, list[str], str]:
    """Walk the SQL once, replacing ``:name`` placeholders.

    Returns ``(converted sql, names in order, sql with literals blanked)``.
    Text inside string literals, quoted identifiers and comments is never a
    placeholder — a ``:`` there is just a character.
    """
    out: list[str] = []
    plain: list[str] = []  # same length, literals replaced by blanks
    order: list[str] = []
    index: dict[str, int] = {}
    i = 0
    length = len(sql)
    while i < length:
        ch = sql[i]
        if ch in "'\"`":
            quote = ch
            end = i + 1
            while end < length:
                if sql[end] == "\\" and quote == "'":  # MySQL backslash escape
                    end += 2
                    continue
                if sql[end] == quote:
                    if end + 1 < length and sql[end + 1] == quote:  # doubled quote
                        end += 2
                        continue
                    break
                end += 1
            literal = sql[i : end + 1]
            out.append(literal)
            plain.append(" " * len(literal))  # a literal is never a placeholder
            i = end + 1
            continue
        if sql.startswith("--", i):
            end = sql.find("\n", i)
            end = length if end < 0 else end
            out.append(sql[i:end])
            plain.append(" " * (end - i))
            i = end
            continue
        if sql.startswith("/*", i):
            end = sql.find("*/", i + 2)
            end = length if end < 0 else end + 2
            out.append(sql[i:end])
            plain.append(" " * (end - i))
            i = end
            continue
        if ch == ":":
            match = _COLON_NAME.match(sql, i)
            if match is not None:
                name = match.group(1)
                if name not in index:
                    order.append(name)
                    index[name] = len(order)
                replacement = render(name, index[name])
                out.append(replacement)
                plain.append(":" + name)
                i = match.end()
                continue
        out.append(ch)
        plain.append(ch)
        i += 1
    return "".join(out), order, "".join(plain)


def to_asyncpg_params(sql: str) -> tuple[str, list[str]]:
    """Rewrite ``:name`` into ``$1``… for asyncpg; returns the names in order.

    A name repeated in the SQL becomes one positional parameter.
    """
    converted, order, _plain = _rewrite(sql, lambda _name, position: f"${position}")
    return converted, order


def placeholders(sql: str) -> set[str]:
    """Names of the ``:name`` placeholders actually used by the query."""
    _converted, _order, plain = _rewrite(sql, lambda name, _position: ":" + name)
    return set(_COLON_NAME.findall(plain))


# ---------------------------------------------------------------------------
# One external database
# ---------------------------------------------------------------------------


@dataclass
class ExternalDb:
    """A named external database: raw SQL over an async connection."""

    name: str
    url: str
    #: connection held by this object (in a request); ``None`` means "open per call"
    connection: AsyncConnection | None = field(default=None, repr=False)
    #: engine shared by every ``ExternalDb`` of the same name
    engine: AsyncEngine = field(repr=False, default=None)  # type: ignore[assignment]

    @property
    def kind(self) -> str:
        return db_kind(self.url)

    @property
    def params_style(self) -> str:
        return "numbered" if self.kind == "postgres" else "named"

    # ---- parameter handling -----------------------------------------

    def _fail(self, message: str) -> ValidationFailed:
        """A wrong call is the module's bug: report it as a readable 422."""
        return ValidationFailed(f"{self.name}: {message}", code="external_sql_params")

    def _prepare(self, sql: str, params: Mapping[str, Any] | None) -> tuple[str, Any]:
        values = dict(params or {})
        if self.kind != "postgres":
            used = placeholders(sql)
            missing = sorted(used - set(values))
            if missing:
                raise self._fail(
                    f"в SQL используется :{missing[0]}, но значение не передано "
                    f"(переданы: {sorted(values) or 'ничего'})"
                )
            extra = sorted(set(values) - used)
            if extra:
                raise self._fail(
                    f"параметры {extra} переданы, но в SQL не используются — "
                    f"опечатка в плейсхолдере иначе молча поменяет запрос"
                )
            return sql, values or None
        converted, order = to_asyncpg_params(sql)
        missing = [n for n in order if n not in values]
        if missing:
            raise self._fail(
                f"в SQL используется :{missing[0]}, но значение не передано "
                f"(переданы: {sorted(values) or 'ничего'})"
            )
        extra = sorted(set(values) - set(order))
        if extra:
            raise self._fail(
                f"параметры {extra} переданы, но в SQL не используются — "
                f"опечатка в плейсхолдере иначе молча поменяет запрос"
            )
        # asyncpg takes positional values; unnumbered style is not used here
        return converted, tuple(values[name] for name in order)

    # ---- execution ---------------------------------------------------

    def _engine(self) -> AsyncEngine:
        """The shared engine; created on first use if the app has not started it."""
        if self.engine is None:
            self.engine = create_external_engine(self.url)
        return self.engine

    async def fetch_all(
        self, sql: str, params: Mapping[str, Any] | None = None
    ) -> list[Mapping[str, Any]]:
        """All rows as mappings (dict-like, JSON-serialisable values)."""
        statement, values = self._prepare(sql, params)
        result = await self._execute(statement, values)
        return [dict(row._mapping) for row in result]

    async def fetch_one(
        self, sql: str, params: Mapping[str, Any] | None = None
    ) -> Mapping[str, Any] | None:
        statement, values = self._prepare(sql, params)
        result = await self._execute(statement, values)
        row: Row[Any] | None = result.first()
        return None if row is None else dict(row._mapping)

    async def fetch_scalar(
        self, sql: str, params: Mapping[str, Any] | None = None, default: Any = None
    ) -> Any:
        statement, values = self._prepare(sql, params)
        result = await self._execute(statement, values)
        value = result.scalar()
        return default if value is None else value

    async def execute(
        self, sql: str, params: Mapping[str, Any] | None = None, *, commit: bool = True
    ) -> int:
        """Run a statement; returns affected rows. ``commit=False`` leaves it to the caller."""
        statement, values = self._prepare(sql, params)
        if self.connection is not None:
            result = await self.connection.execute(text(statement), values)
            if commit:
                await self.connection.commit()
            return max(result.rowcount or 0, 0)
        async with self._engine().begin() as conn:
            result = await conn.execute(text(statement), values)
            return max(result.rowcount or 0, 0)

    async def execute_many(self, sql: str, rows: Iterable[Mapping[str, Any]], *, commit: bool = True) -> int:
        """Many rows in one transaction (any of them failing rolls all back)."""
        sequence = list(rows)
        if not sequence:
            return 0
        prepared = [self._prepare(sql, row) for row in sequence]
        statement = prepared[0][0]
        values = [p[1] for p in prepared]
        if self.connection is not None:
            result = await self.connection.execute(text(statement), values)
            if commit:
                await self.connection.commit()
            return max(result.rowcount or 0, 0)
        async with self._engine().begin() as conn:
            result = await conn.execute(text(statement), values)
            return max(result.rowcount or 0, 0)

    async def ping(self) -> bool:
        try:
            return await self.fetch_scalar("select 1") == 1
        except Exception:  # a probe reports, never raises
            logger.warning("external database %s is not reachable", self.name)
            return False

    async def _execute(self, statement: str, values: Any) -> Any:
        if self.connection is not None:
            return await self.connection.execute(text(statement), values)
        async with self._engine().connect() as conn:
            return await conn.execute(text(statement), values)


def create_external_engine(url: str) -> AsyncEngine:
    """An engine tuned for foreign databases: small pool, health check on borrow."""
    extra: dict[str, Any] = {}
    if db_kind(url) == "sqlite":
        extra["connect_args"] = {"check_same_thread": False}
    return create_async_engine(url, pool_pre_ping=True, pool_size=5, max_overflow=10, **extra)


# ---------------------------------------------------------------------------
# The registry of external databases
# ---------------------------------------------------------------------------


class ExternalDatabases:
    """Every external database declared in ``.env``, keyed by name."""

    def __init__(self, urls: Mapping[str, str] | None = None) -> None:
        self._urls = {name.lower(): normalise_external_url(url) for name, url in (urls or {}).items()}
        self._objects: dict[str, ExternalDb] = {}

    # ---- lookup ------------------------------------------------------

    @property
    def names(self) -> list[str]:
        return sorted(self._urls)

    def describe(self) -> list[dict[str, str]]:
        """Names and kinds only — never credentials (for ``/health`` and logs)."""
        return [{"name": name, "kind": db_kind(self._urls[name])} for name in self.names]

    def has(self, name: str) -> bool:
        return name.lower() in self._urls

    def db(self, name: str) -> ExternalDb:
        """The database object for ``name`` (scripts, services, background jobs)."""
        key = name.lower()
        if key not in self._urls:
            raise ConfigurationError(
                f"Внешняя база '{name}' не объявлена: добавьте DB_{key.upper()}_URL в .env "
                f"(объявлены: {', '.join(self.names) or 'ни одной'})",
                code="database_not_declared",
            )
        if key not in self._objects:
            self._objects[key] = ExternalDb(name=key, url=self._urls[key])
        return self._objects[key]

    def get(self, name: str) -> ExternalDb | None:
        return self.db(name) if self.has(name) else None

    # ---- request scope ----------------------------------------------

    async def connection_for(self, name: str) -> AsyncIterator[ExternalDb]:
        """Yield the database with a connection borrowed for the request."""
        item = self.db(name)
        async with item._engine().connect() as conn:
            yield ExternalDb(name=item.name, url=item.url, connection=conn, engine=item.engine)

    # ---- lifecycle ---------------------------------------------------

    async def start(self) -> None:
        """Create engines (no connections yet) and log what was declared."""
        for name in self.names:
            self.db(name).engine = create_external_engine(self._urls[name])
        if self.names:
            logger.info(
                "external databases: %s",
                ", ".join(f"{d['name']} ({d['kind']})" for d in self.describe()),
            )

    async def close(self) -> None:
        for item in self._objects.values():
            if item.engine is not None:
                await item.engine.dispose()
        self._objects.clear()


_registry: ExternalDatabases = ExternalDatabases()


def get_external_databases() -> ExternalDatabases:
    return _registry


def configure_external_databases(urls: Mapping[str, str] | None = None) -> ExternalDatabases:
    """Replace the registry (explicit urls, or whatever ``.env`` declares)."""
    global _registry
    _registry = ExternalDatabases(urls if urls is not None else declared_names())
    return _registry


def declare_registry(registry: ExternalDatabases) -> None:
    """Make ``registry`` the process-wide one (create_app does it)."""
    global _registry
    _registry = registry


def reset_external_databases() -> None:
    global _registry
    _registry = ExternalDatabases()


def external(name: str) -> Any:
    """FastAPI dependency for one external database: ``Depends(external("crm"))``.

    The registry is resolved at call time, so a module can import this at module
    level, before ``create_app`` has declared the databases.
    """

    async def dependency() -> AsyncIterator[ExternalDb]:
        async for item in _registry.connection_for(name):
            yield item

    dependency.__name__ = f"external_{name}"
    return dependency


def db(name: str) -> ExternalDb:
    """Outside FastAPI (services, scripts): open per call, no request scope."""
    return _registry.db(name)

