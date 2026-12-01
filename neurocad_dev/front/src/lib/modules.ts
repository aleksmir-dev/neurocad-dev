// Registry that lets a *module* plug its screens into the library's SPA.
//
// The library never imports module code: a module (its own package or plugin)
// calls `installModule` once, before the app is rendered, and names the routes
// it owns. Routes are matched by the current pathname, so a module can give
// every instance its own screen:
//
//   installModule({
//     name: "backups",
//     pages: {
//       "/core/backups/:navId": BackupsPage,      // instance screen
//       "/core/backups": BackupsIntro,            // optional landing page
//     },
//   });
//
// `BackupsPage` receives `{ params }` from react-router-dom; `params.navId`
// is the card the visitor clicked — the exact key the module uses for its data.
import type { ComponentType } from "react";

export interface ModuleUi {
  name: string;
  title?: string;
  pages: Record<string, ComponentType<PageProps>>;
}

type PageProps = { params: Readonly<Record<string, string | undefined>> };

const registry = new Map<string, ComponentType<PageProps>>();

export function installModule(module: ModuleUi): void {
  for (const [path, page] of Object.entries(module.pages)) {
    if (!path.startsWith("/")) {
      throw new Error(`module ${module.name}: page route must start with "/" (got "${path}")`);
    }
    registry.set(path, page);
  }
}

/** Registered routes — consumed by the module host and by routing checks. */
export function modulePages(): Map<string, ComponentType<PageProps>> {
  return registry;
}

export function resetModules(): void {
  registry.clear();
}
