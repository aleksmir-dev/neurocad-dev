// neurocad_dev/front/vite.config.ts

import { dirname, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const FRONT_DIR = dirname(fileURLToPath(import.meta.url));

// A project keeps its modules in <project>/app/core next to this frontend; a
// module may bring its own screen at app/core/<module>/front/entry.tsx.
// The workspace root must therefore include that folder: Vite only bundles
// files inside it. Nothing is enumerated — the glob in lib/modules.ts finds
// whatever is there.
const SEARCH_ROOT = resolve(FRONT_DIR, "..");

// The UI is served by the FastAPI app at /auth, /users, /admin, /profile —
// same origin, so no CORS and no API base URL are needed in the bundle.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    fs: { allow: [SEARCH_ROOT] },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    // The SPA uses history-mode routes (/profile, /admin/users, ...); FastAPI
    // serves index.html for them (see server.py) — no extra build input needed.
    // Everything must be resolvable at run time; the wheel ships only dist/.
    assetsInlineLimit: 0,
  },
});
