#!/usr/bin/env bash
# scripts/build_frontend.sh

# Build the bundled UI: npm install + vite build into neurocad_dev/front/dist.
# The wheel ships dist/, so run this before `python -m build`.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONT="${HERE}/../neurocad_dev/front"

cd "${FRONT}"
if [[ ! -d node_modules ]]; then
  npm ci
fi
npx tsc --noEmit
npx vite build
echo "UI built: ${FRONT}/dist"
