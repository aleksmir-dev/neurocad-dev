#!/usr/bin/env bash
# deploy.sh — copy a built artifact into /opt/{{project_name}}/<side>/releases/<version>
# and atomically switch the `current` symlink. Rollback = repoint the symlink.
#
#   deploy/scripts/deploy.sh back  0.1.0 /tmp/back-0.1.0      # dir with app/, alembic/, alembic.ini, pyproject.toml
#   deploy/scripts/deploy.sh front 0.1.0 /tmp/front-0.1.0     # dir with dist/
#   deploy/scripts/deploy.sh back  rollback 0.0.9             # switch back (no source needed)
#
# front: nginx serves /opt/{{project_name}}/front/current/dist, no service
#        restart is needed — the symlink is switched atomically.
# back:  venv is created inside the release; the unit is restarted.
#
# /opt/{{project_name}}/data (app:app 750) is the only state and is never recreated.
set -euo pipefail

APP="{{project_name}}"
ROOT="/opt/${APP}"
SIDE="${1:?usage: deploy.sh <back|front> <version|rollback> [source dir]}"
MODE="${2:?version is required}"
SRC="${3:-}"

case "${SIDE}" in
  back|front) ;;
  *) echo "side must be 'back' or 'front'" >&2; exit 2 ;;
esac

# ---- rollback: repoint the symlink ---------------------------------------
if [[ "${MODE}" == "rollback" ]]; then
  TARGET="${ROOT}/${SIDE}/releases/${SRC:?rollback needs a version}"
  [[ -d "${TARGET}" ]] || { echo "no such release: ${TARGET}" >&2; exit 1; }
  ln -sfn "${TARGET}" "${ROOT}/${SIDE}/current"
  [[ "${SIDE}" == "back" ]] && systemctl restart "${APP}-backend"
  echo "rolled ${SIDE} back to $(basename "${TARGET}")"
  exit 0
fi

VERSION="${MODE}"
[[ -n "${SRC}" ]] || { echo "source directory is required for a deploy" >&2; exit 2; }
TARGET="${ROOT}/${SIDE}/releases/${VERSION}"

install -d -m 750 -o app -g app "${ROOT}/data"
install -d -m 755 "${ROOT}/${SIDE}/releases"

if [[ -e "${TARGET}" ]]; then
  echo "${TARGET} already exists — bump the version or remove it" >&2
  exit 1
fi

cp -a "${SRC}" "${TARGET}"
chown -R app:app "${TARGET}"

if [[ "${SIDE}" == "back" ]]; then
  python3 -m venv "${TARGET}/venv"
  "${TARGET}/venv/bin/pip" install --quiet --upgrade pip
  "${TARGET}/venv/bin/pip" install --quiet "${TARGET}"
fi

ln -sfn "${TARGET}" "${ROOT}/${SIDE}/current.new"
mv -Tf "${ROOT}/${SIDE}/current.new" "${ROOT}/${SIDE}/current"

if [[ "${SIDE}" == "back" ]]; then
  systemctl restart "${APP}-backend"
  systemctl --no-pager --lines=0 status "${APP}-backend" || true
fi

echo "deployed ${SIDE} ${VERSION} -> ${TARGET}"

