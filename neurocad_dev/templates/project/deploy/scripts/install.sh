#!/usr/bin/env bash
# install.sh — link the repo-owned deploy configs into systemd and nginx.
#
# The files in deploy/systemd/ and deploy/nginx/ are the source of truth:
# edits happen in the repo, then this script re-links and reloads.
#
#   sudo deploy/scripts/install.sh            # link + reload
#   sudo deploy/scripts/install.sh --no-reload
set -euo pipefail

APP="{{project_name}}"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DEPLOY="${PROJECT_DIR}/deploy"
RELOAD=1
[[ "${1:-}" == "--no-reload" ]] && RELOAD=0

[[ "${EUID}" -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }

echo "== systemd units =="
for unit in "${DEPLOY}"/systemd/*.service; do
  name="$(basename "${unit}")"
  ln -sfn "${unit}" "/etc/systemd/system/${name}"
  echo "  /etc/systemd/system/${name} -> ${unit}"
done

echo "== env files =="
install -d -m 750 "/etc/${APP}"
for side in backend frontend; do
  src="${DEPLOY}/${side}.env.example"
  dst="/etc/${APP}/${side}.env"
  if [[ -e "${dst}" ]]; then
    echo "  keep ${dst}"
  else
    install -m 640 -o root -g app "${src}" "${dst}"
    echo "  created ${dst} (root:app 640) — fill in the secrets"
  fi
done

echo "== nginx site =="
ln -sfn "${DEPLOY}/nginx/${APP}.conf" "/etc/nginx/sites-available/${APP}.conf"
ln -sfn "/etc/nginx/sites-available/${APP}.conf" "/etc/nginx/sites-enabled/${APP}.conf"
echo "  /etc/nginx/sites-available/${APP}.conf -> ${DEPLOY}/nginx/${APP}.conf"
echo "  /etc/nginx/sites-enabled/${APP}.conf   -> sites-available"

echo "== prod directories =="
install -d -m 755 "/opt/${APP}/back/releases" "/opt/${APP}/front/releases"
install -d -m 750 -o app -g app "/opt/${APP}/data"

if [[ "${RELOAD}" -eq 1 ]]; then
  systemctl daemon-reload
  nginx -t
  systemctl enable --now "${APP}-backend" || true
  systemctl reload nginx
  echo "reloaded systemd and nginx"
fi
