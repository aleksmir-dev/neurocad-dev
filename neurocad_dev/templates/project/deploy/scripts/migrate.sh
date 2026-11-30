#!/usr/bin/env bash
# migrate.sh — apply Alembic migrations for the *current* backend release.
#
#   sudo deploy/scripts/migrate.sh
set -euo pipefail

APP="{{project_name}}"
CURRENT="/opt/${APP}/back/current"
ENV_FILE="/etc/${APP}/backend.env"

[[ -x "${CURRENT}/venv/bin/alembic" ]] || {
  echo "no alembic in ${CURRENT}/venv — is the release installed?" >&2
  exit 1
}

cd "${CURRENT}"
set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

"${CURRENT}/venv/bin/alembic" -c alembic.ini upgrade head
echo "migrations applied: ${CURRENT}"
