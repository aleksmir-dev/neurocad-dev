// Runtime configuration for the SPA.
//
// VITE_* values are baked in at build time. For runtime switching without a
// rebuild, inject `window.__ENV__` from nginx (see deploy/nginx) or fetch
// GET /config from the API — this module is the single place to change.
declare global {
  interface Window {
    __ENV__?: Record<string, string | undefined>;
  }
}

const runtime = typeof window !== "undefined" ? window.__ENV__ ?? {} : {};

export const config = {
  apiBaseUrl: runtime.VITE_API_BASE_URL ?? import.meta.env.VITE_API_BASE_URL ?? "",
  appTitle: "API playground", // title lives in index.html; edit here if the UI needs it
} as const;
