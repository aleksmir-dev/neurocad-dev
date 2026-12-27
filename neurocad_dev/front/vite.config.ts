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

// The module-screen glob only makes sense in a project that composes its own
// frontend (its vite config supplies ~/app/core and the project root). The
// SPA shipped inside the wheel has no such root, so the glob is replaced with
// an empty object instead of being left for the browser to choke on.
function stripModuleGlob() {
  return {
    name: "neurocad-strip-module-glob",
    transform(code: string, id: string) {
      if (!id.includes("lib/modules")) return null;
      return code.replace(/import\.meta\.glob\([^)]*\)[^;]*;?/g, "{}");
    },
  };
}

// The UI is served by the FastAPI app at /auth, /users, /admin, /profile —
// same origin, so no CORS and no API base URL are needed in the bundle.
export default defineConfig({
  plugins: [react(), stripModuleGlob()],
  // Чат-порт assistent-ai читает базовый адрес модели из __API_ORIGIN__;
  // в библиотеке чат живёт под /chat (прокси к DeepSeek).
  define: {
    __API_ORIGIN__: JSON.stringify("/api/chat"),
  },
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
