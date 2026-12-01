# Release notes

Короткие заметки для [GitHub Releases](https://github.com/aleksmir-dev/neurocad-dev/releases).
Полная история изменений — в [CHANGELOG.md](CHANGELOG.md).

Порядок выпуска:

1. Обновить раздел `Unreleased` в CHANGELOG.md, перенести его в новую версию;
2. добавить сюда заметки для GitHub, подняв версию в `version.py` и `pyproject.toml`;
3. `git tag -a vX.Y.Z -m "…" && git push origin vX.Y.Z`.

---

## 0.4.0 — 2026-12-01 · [PyPI](https://pypi.org/project/neurocad-dev/0.4.0/)

**Навигатор: модуль — класс, карточка — его экземпляр.**

- Каталог карточек по адресу `/`: личное дерево у каждого, общее — то, что
  суперадмин открыл всем. Гость видит только общее и не может ничего менять.
- Все данные экземпляра — под `nav_id`; модуль сам решает, что показать
  посетителю.
- Роли и права на модули: нет права — модуля не видно.
- Каталог модулей собирается из папок `/core/` автоматически (виден только
  суперадмину).
- Модуль подключает свой экран через `installModule` и получает `nav_id`.
- Удаление всегда мягкое: карточку можно восстановить.

**Обновление:** `pip install --upgrade neurocad-dev`, затем
`neurocad-dev migrate` — появится ревизия `20261201_0002` (таблицы `nc_nav`,
`nc_modules`, `nc_roles`, `nc_role_modules` и три системные роли).

**Ограничения:** модульных экранов в библиотеке нет (первый — `backups` —
будет отдельным проектом); редактор прав пока через API, без UI.

## 0.3.0 — 2026-12-01 · [PyPI](https://pypi.org/project/neurocad-dev/0.3.0/)

**Соцвход и настройки в админке.**

- Вход через **Яндекс, VK ID, Сбер ID, Mail.ru и MAX** (PKCE, `state`,
  `nonce`, проверка подписи `initData`). Выключенный провайдер не показывается
  и отдаёт 404.
- Страница **`/admin/settings`**: капча, SMTP, сроки сессий, лимиты и каждый
  провайдер — всё в базе, важнее `.env`, секреты зашифрованы, применяется без
  перезапуска.
- **Миграции**: `neurocad-dev migrate / revision / downgrade / check`;
  ревизии в `alembic/versions/<год>/<месяц>/<день>/`.
- Профиль: привязка и отвязка соцсетей; нельзя отвязать последний способ входа.
- UX: скелетоны, заметный фокус клавиатуры, компактный мобильный режим.

**Обновление:** `pip install --upgrade neurocad-dev`. `uvicorn` и `alembic`
теперь приходят с пакетом. Если схемой управляет Alembic — запустите
`neurocad-dev migrate` (появились таблицы `nc_identities`, `nc_oauth_states`,
`nc_settings`); иначе таблицы создадутся автоматически при старте.

**Ограничения:** соцвходы проверены на локальном фейк-провайдере, не на живых
ключах; PostgreSQL/MySQL проверены по DDL, не на серверах.

## 0.2.0 — 2026-12-01 · [PyPI](https://pypi.org/project/neurocad-dev/0.2.0/)

**`pip install neurocad-dev` + `main.py` + `.env` = рабочее приложение.**

- Вход, регистрация с подтверждением по email, сброс и смена пароля, сессии
  с мгновенным отзывом, лимиты попыток.
- Капча: `math`, Yandex SmartCaptcha, Cloudflare Turnstile.
- Админка: пользователи, роли, блокировка, временный пароль, статистика.
- Профиль пользователя.
- React-интерфейс внутри пакета, PostgreSQL через `asyncpg`.

**Обновление:** версия ставится поверх 0.1.1; существующие проекты на
примитивах (`create_app(title=…)`) продолжают работать.

## 0.1.1 — 2026-11-30 · [PyPI](https://pypi.org/project/neurocad-dev/0.1.1/)

**Breaking:** удалён генератор проектов и `neurocad-dev init`.

- Добавлены `core.discovery` (автоподключение `app/core/*`), `core.errors`
  и `core.dependencies.BearerAuth`.
- Исправлено: токены `create_access_token()` получили `type="access"`.

## 0.1.0 — 2026-11-30 · [PyPI](https://pypi.org/project/neurocad-dev/0.1.0/)

Первый выпуск: `App`, `Module`, `create_app`, `Settings`, `utils`
(security, crypto, cors, lifespan, logging, testing), `db` для SQLite и MySQL.
