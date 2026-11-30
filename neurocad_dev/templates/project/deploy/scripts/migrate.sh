#!/usr/bin/env bash
# migrate.sh — run database migrations for the *current* backend release.
# The template has no alembic yet; add `alembic` and drop the guard below.
set -euo pipefail

APP="{{project_name}}"
CURRENT="/opt/${APP}/back/current"

if [[ -d "${CURRENT}/alembic" ]]; then
  cd "${CURRENT}"
  "${CURRENT}/venv/bin/alembic" -c alembic.ini upgrade head
  echo "migrations applied"
else
  echo "no alembic/ in ${CURRENT} — nothing to migrate"
fi
