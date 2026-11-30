#!/usr/bin/env bash
# backup.sh — copy the only non-reproducible state: /opt/{{project_name}}/data
# (SQLite DB + WAL are consistent when copied together). Run from cron.
#
#   /etc/cron.d/{{project_name}}: 15 3 * * * root /opt/{{project_name}}/deploy/backup.sh
set -euo pipefail

APP="{{project_name}}"
DATA="/opt/${APP}/data"
DEST="/var/backups/${APP}"
STAMP="$(date +%Y%m%d-%H%M%S)"
KEEP_DAYS="${KEEP_DAYS:-14}"

install -d -m 750 -o root -g root "${DEST}"
tar czf "${DEST}/data-${STAMP}.tar.gz" -C "${DATA}" .
find "${DEST}" -name 'data-*.tar.gz' -mtime "+${KEEP_DAYS}" -delete
echo "backup: ${DEST}/data-${STAMP}.tar.gz"
