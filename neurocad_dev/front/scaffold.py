# neurocad_dev/front/scaffold.py

"""Set up a project's own frontend that bundles module screens.

A project keeps its modules in ``app/core/<module>/``; a module may ship a
screen at ``app/core/<module>/front/entry.tsx``. The screen is compiled by the
*project's* Vite together with the SPA from the installed library, so nothing
has to be listed by hand — copying the module folder is the whole step.

This module writes the small ``front/`` directory such a project needs::

    neurocad-dev frontend            # create front/ next to app/
    cd front && npm install && npm run build

and prints what to add to ``main.py``.
"""

from __future__ import annotations

import json
import shutil
from importlib.resources import files
from pathlib import Path

__all__ = ["frontend_package_dir", "library_root", "scaffold_frontend"]

_PACKAGE_JSON = {
    "name": "project-ui",
    "private": True,
    "type": "module",
    "scripts": {"dev": "vite", "build": "vite build", "typecheck": "tsc --noEmit"},
    "dependencies": {
        "react": "^19.3.1",
        "react-dom": "^19.3.1",
        "react-router-dom": "^7.18.7",
    },
    "devDependencies": {
        "@types/react": "^19.2.0",
        "@types/react-dom": "^19.2.0",
        "@vitejs/plugin-react": "^6.3.0",
        "typescript": "^5.9.3",
        "vite": "^8.4.0",
    },
}

_INDEX_HTML = """<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>neurocad-dev</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
"""

_MAIN_TSX = """// front/src/main.tsx

// The library's SPA plus every screen found in app/core/<module>/front/entry.tsx.
import { startApp } from "@neurocad/app";

void startApp();
"""

_VITE_CONFIG = """// front/vite.config.ts

// Only paths are configured here — no module is listed by hand. Screens live
// next to their code in app/core/<module>/front/entry.tsx and the library's
// registry picks them up with a glob; this file makes them reachable.
//
// LIB_ROOT is the root of the installed library (the folder that contains the
// neurocad_dev/ package);  writes the real path here.
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const LIB_ROOT = __NEUROCAD_LIB_ROOT__;
const LIB = resolve(LIB_ROOT, "neurocad_dev/front/src");
// project root: where app/ lives
const PROJECT = resolve(import.meta.dirname, "..");

export default defineConfig({
  plugins: [react()],
  // чат-порт читает базовый адрес модели из __API_ORIGIN__ (в библиотеке — /chat)
  define: { __API_ORIGIN__: JSON.stringify("/chat") },
  resolve: {
    alias: [
      // "~" = project root, so the glob in lib/modules.ts can find app/core/*
      { find: "~", replacement: PROJECT },
      // a screen lives outside this front/, so React resolves to its one copy
      { find: /^react$/, replacement: resolve(import.meta.dirname, "node_modules/react/index.js") },
      { find: /^react\\/jsx-runtime$/, replacement: resolve(import.meta.dirname, "node_modules/react/jsx-runtime.js") },
      { find: /^react\\/jsx-dev-runtime$/, replacement: resolve(import.meta.dirname, "node_modules/react/jsx-dev-runtime.js") },
      { find: /^react-dom\\/client$/, replacement: resolve(import.meta.dirname, "node_modules/react-dom/client.js") },
      { find: /^react-router-dom$/, replacement: resolve(import.meta.dirname, "node_modules/react-router-dom/dist/index.mjs") },
      // what a module screen imports
      { find: "@neurocad/module-entry", replacement: resolve(LIB, "lib/module-entry/index.ts") },
      { find: "@neurocad/modules", replacement: resolve(LIB, "lib/modules.ts") },
      { find: "@neurocad/app", replacement: resolve(LIB, "app.tsx") },
      { find: "@", replacement: LIB },
    ],
  },
  build: { outDir: resolve(PROJECT, "ui_dist"), emptyOutDir: true },
  server: { fs: { allow: [LIB_ROOT, PROJECT] } },
});
"""

_ENTRY_EXAMPLE = """// app/core/subscribe/front/entry.tsx — an example of a module screen.
import { Button, Card, CardBody, defineModule } from "@neurocad/module-entry";

function SubscribeScreen({ navId }: { navId: number }) {
  return (
    <Card>
      <CardBody>
        <div>Карточка #{navId}</div>
        <Button variant="primary">Действие</Button>
      </CardBody>
    </Card>
  );
}

export default defineModule({
  name: "subscribe",
  pages: { "/core/subscribe/:navId": SubscribeScreen },
});
"""


def library_root() -> Path:
    """The installed library's root: the folder that holds neurocad_dev/."""
    return Path(str(files("neurocad_dev"))).parent


def frontend_package_dir() -> Path:
    """Where the library's own frontend sources live (what the project imports)."""
    return Path(str(files("neurocad_dev.front")))


def scaffold_frontend(project_root: str | Path, *, force: bool = False) -> Path:
    """Create ``<project>/front`` wired to the installed library; returns its path."""
    root = Path(project_root).resolve()
    front = root / "front"
    if (front / "vite.config.ts").exists() and not force:
        return front  # already set up — never overwrite someone's edits
    (front / "src").mkdir(parents=True, exist_ok=True)

    (front / "package.json").write_text(json.dumps(_PACKAGE_JSON, indent=2) + "\n", encoding="utf-8")
    (front / "index.html").write_text(_INDEX_HTML, encoding="utf-8")
    (front / "src" / "main.tsx").write_text(_MAIN_TSX, encoding="utf-8")
    (front / "vite.config.ts").write_text(
        _VITE_CONFIG.replace("__NEUROCAD_LIB_ROOT__", json.dumps(str(library_root()))),
        encoding="utf-8",
    )

    tsconfig = frontend_package_dir() / "tsconfig.json"
    if tsconfig.is_file():
        shutil.copyfile(tsconfig, front / "tsconfig.json")

    example = root / "app" / "core" / "subscribe" / "front"
    if not example.exists() and not (root / "app" / "core").is_dir():
        example.mkdir(parents=True, exist_ok=True)
        (example / "entry.tsx").write_text(_ENTRY_EXAMPLE, encoding="utf-8")

    return front
