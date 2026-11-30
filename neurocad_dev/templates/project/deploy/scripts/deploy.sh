#!/usr/bin/env bash
# deploy.sh — copy a built artifact into /opt/{{project_name}}/releases/<version>
# and atomically switch the `current` symlink. Rollback = repoint the symlink.
#
#   deploy/scripts/deploy.sh back 0.1.0
#   deploy/scripts/deploy.sh front 0.1.0
#   deploy/scripts/deploy.sh rollback back 0.1.0    # switch back to a previous release
#
# Produces in prod (no .git there, only artifacts):
#   /opt/{{project_name}}/back/current -> releases/<version>
#   /opt/{{project_name}}/front/current -> releases/<version>
#   /opt/{{project_name}}/data           app:app 750, never recreated
set -euo pipefail

APP="{{project_name}}"
ROOT="/opt/${APP}"
SIDE="${1:?usage: deploy.sh <back|front> <version>|rollback <back|front> <version>}"
VERSION="${2:?version is required}"
SRC="${3:?source directory is required (e.g. /tmp/${SIDE}-${VERSION})}"

case "${SIDE}" in
  back|front) ;;
  *) echo "side must be 'back' or 'front'" >&2; exit 2 ;;
esac

if [[ "${VERSION}" == "rollback" ]]; then
  VERSION="${3:?rollback needs a version}"
  ln -sfn "${ROOT}/${SIDE}/releases/${VERSION}" "${ROOT}/${SIDE}/current"
  systemctl restart "${APP}-${SIDE}"
  echo "rolled ${SIDE} back to ${VERSION}"
  exit 0
fi

TARGET="${ROOT}/${SIDE}/releases/${VERSION}"
install -d -m 750 "${ROOT}/data"
install -d -m 755 "${ROOT}/${SIDE}/releases"

if [[ -e "${TARGET}" ]]; then
  echo "${TARGET} already exists — bump the version or remove it" >&2
  exit 1
fi

cp -a "${SRC}" "${TARGET}"
chown -R app:app "${TARGET}" "${ROOT}/data"

if [[ "${SIDE}" == "back" ]]; then
  python3 -m venv "${TARGET}/venv"
  "${TARGET}/venv/bin/pip" install --quiet --upgrade pip
  "${TARGET}/venv/bin/pip" install --quiet "${TARGET}"
fi

ln -sfn "${TARGET}" "${ROOT}/${SIDE}/current.new"
mv -Tf "${ROOT}/${SIDE}/current.new" "${ROOT}/${SIDE}/current"

systemctl restart "${APP}-${SIDE}"
systemctl --no-pager --lines=0 status "${APP}-${SIDE}" || true
echo "deployed ${SIDE} ${VERSION} -> ${TARGET}"
