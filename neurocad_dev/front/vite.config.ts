// neurocad_dev/front/vite.config.ts

import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The UI is served by the FastAPI app at /auth, /users, /admin, /profile —
// same origin, so no CORS and no API base URL are needed in the bundle.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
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
