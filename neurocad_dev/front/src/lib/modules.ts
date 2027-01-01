// neurocad_dev/front/src/lib/modules.ts

// Module screens — a module plugs itself in, nothing else is edited.
//
// Two ways a module can bring a screen, both without touching this file or any
// other registry:
//
// 1. Inside the module folder (projects built with the library):
//
//        app/core/subscribe/
//        ├── module.py                 # router
//        └── front/entry.tsx           # export default function Page({ navId })
//
//    Vite ships a build-time glob, so copying the folder is enough: the entry
//    is picked up automatically (see `import.meta.glob` at the bottom).
//
// 2. As a separate project (own npm build): the module ships a JS bundle that
//    calls `installModule(...)`. The library serves it at /ui/<name>.js and the
//    SPA imports every listed bundle at start-up (/auth/config → `uiEntries`).
//
// Either way the component receives `navId` — the id of the card the visitor
// opened, which is the key the module keeps its data under.
import { createElement } from "react";
import type { ComponentType } from "react";

export interface ModuleEntryProps {
  /** id of the nav card that was opened — the key of the module's data */
  navId: number;
  /** raw params from the route, for anything extra */
  params: Readonly<Record<string, string | undefined>>;
}

/** Пункт меню приложения, который модуль может добавить или заменить. */
export interface ModuleMenuItem {
  key: string;
  title: string;
  /** путь от корня; ``:navId`` подставляется активным экземпляром */
  path: string;
  icon?: string;
  /** пункт только администратору */
  admin?: boolean;
  /** вставить после пункта с этим ключом (иначе — в конце) */
  after?: string;
}

/** Особенности замены пункта меню (имя/путь/иконка) существующего раздела. */
export interface ModuleMenuPatch {
  title?: string;
  path?: string;
  icon?: string;
}

export interface ModuleUi {
  name: string;
  title?: string;
  /** ``"/core/subscribe/:navId": Page`` — the route the module owns */
  pages: Record<string, ComponentType<ModuleEntryProps>>;
  /**
   * Экраны-«вкладки» для точек расширения (slots): ``{ screenKey: Component }``.
   * Их рендерит ``<ExtTabs slot="..." />`` в экране модуля-хоста (например
   * «Профиль пользователя» → вкладка «Баланс и тариф» из billing).
   */
  screens?: Record<string, ComponentType<ModuleEntryProps>>;
  /**
   * Заменить экран ядра: пути страниц (как в ``pages``), например
   * ``"/core/webapp/:navId/users"`` — экран «Пользователи»; ``"/login"`` —
   * вход; ``"/modules"`` — каталог модулей. Экран берётся из ``pages`` по
   * тому же пути. Ядро рисует его вместо своего (обёртки RequireAuth и т.п.
   * сохраняются).
   */
  replaces?: string[];
  /**
   * Меню приложения: переименовать/перенаправить пункты ядра и добавить свои.
   * ``{ items: { users: { title: "Клиенты" } }, add: [{ key, title, path }] }``
   */
  menu?: {
    items?: Record<string, ModuleMenuPatch>;
    add?: ModuleMenuItem[];
  };
}

export interface ModuleRegistry {
  install(module: ModuleUi): void;
  pages(): Record<string, ComponentType<ModuleEntryProps>>;
  /** заголовки модулей (title из defineModule) — для шапки/меню */
  titles(): Record<string, string>;
  routeTitle(pathname: string): string | null;
  /** имя модуля, которому принадлежит путь (экран, карточка /core/<module>/… или null) */
  moduleForPath(pathname: string): string | null;
  /** экран-замена ядра для пути-шаблона (например ``/core/webapp/:navId/users``) */
  pageOverride(pattern: string): { page: ComponentType<ModuleEntryProps>; module: string } | null;
  /** все замены страниц ядра: ``{ pattern: module }`` */
  pageOverrides(): Record<string, string>;
  /** правки/добавления меню приложения от модулей */
  menu(): { items: Record<string, ModuleMenuPatch>; add: ModuleMenuItem[] };
  /** экран-«вкладка» модуля для слота (key из EXTENDS) или null */
  screen(module: string, key: string): ComponentType<ModuleEntryProps> | null;
  /** основной экран модуля для карточки /core/<module>/<navId> (его page или первый screen) */
  entryPage(module: string): ComponentType<ModuleEntryProps> | null;
}

/** What a module screen's entry file returns: name + the routes it owns. */
export function defineModule(module: ModuleUi): ModuleUi {
  installModule(module);
  return module;
}

export interface ModuleMatch {
  page: ComponentType<ModuleEntryProps>;
  params: Record<string, string>;
}

declare global {
  interface Window {
    /** shared by the SPA and every plugin bundle: one registry, any number of scripts */
    __neurocad_modules__?: ModuleRegistry;
    /** what a plugin bundle calls; set by the SPA in main.tsx */
    neurocadInstallModule?: (module: ModuleUi) => void;
  }
}

function createRegistry(): ModuleRegistry {
  const pages = new Map<string, ComponentType<ModuleEntryProps>>();
  const pageModule = new Map<string, string>();
  const titles = new Map<string, string>();
  // Замены экранов ядра: pattern → { page, module } (объявляются в replaces)
  const overrides = new Map<string, { page: ComponentType<ModuleEntryProps>; module: string }>();
  // Меню приложения от модулей: правки существующих пунктов и добавленные
  const menuItems: Record<string, ModuleMenuPatch> = {};
  const menuAdd: ModuleMenuItem[] = [];
  const screens = new Map<string, ComponentType<ModuleEntryProps>>();
  const api: ModuleRegistry = {
    install(module) {
      if (module.title) titles.set(module.name, module.title);
      for (const [key, comp] of Object.entries(module.screens ?? {})) {
        screens.set(`${module.name}:${key}`, comp);
      }
      for (const [path, page] of Object.entries(module.pages)) {
        if (!path.startsWith("/")) {
          throw new Error(`module ${module.name}: page route must start with "/" (got "${path}")`);
        }
        pages.set(path, page);
        pageModule.set(path, module.name);
      }
      for (const pattern of module.replaces ?? []) {
        const page = module.pages[pattern];
        if (!page) {
          // замена без экрана: должно быть в pages с тем же путём
          console.warn(`module ${module.name}: replaces "${pattern}" has no page in pages — ignored`);
          continue;
        }
        const prev = overrides.get(pattern);
        if (prev && prev.module !== module.name) {
          console.warn(
            `page "${pattern}" is already replaced by module "${prev.module}" — module "${module.name}" ignored`,
          );
          continue;
        }
        overrides.set(pattern, { page, module: module.name });
      }
      if (module.menu?.items) {
        for (const [key, patch] of Object.entries(module.menu.items)) {
          menuItems[key] = { ...(menuItems[key] ?? {}), ...patch };
        }
      }
      for (const item of module.menu?.add ?? []) {
        if (!menuAdd.some((m) => m.key === item.key)) menuAdd.push(item);
      }
    },
    pages: () => Object.fromEntries(pages),
    titles: () => Object.fromEntries(titles),
    pageOverride: (pattern: string) => overrides.get(pattern) ?? null,
    pageOverrides: () => Object.fromEntries([...overrides].map(([k, v]) => [k, v.module])),
    menu: () => ({ items: { ...menuItems }, add: [...menuAdd] }),
    screen: (module: string, key: string) => screens.get(`${module}:${key}`) ?? null,
    entryPage(module: string) {
      // страница модуля ровно /<module>, иначе — первая его страница
      const direct = pages.get(`/${module}`);
      if (direct) return direct;
      for (const [path, page] of pages) {
        if (pageModule.get(path) === module) return page;
      }
      // либо первый экран из screens (module:key)
      for (const [key, comp] of screens) {
        if (key.startsWith(`${module}:`)) return comp;
      }
      return null;
    },
    routeTitle(pathname) {
      for (const [pattern, page] of pages) {
        if (matchPath(pattern, pathname)) {
          const name = pageModule.get(pattern);
          return (name && titles.get(name)) || null;
        }
      }
      return null;
    },
    moduleForPath(pathname) {
      for (const pattern of pages.keys()) {
        if (matchPath(pattern, pathname)) return pageModule.get(pattern) ?? null;
      }
      const core = /^\/core\/([^/]+)\/(\d+)(?:\/|$)/.exec(pathname);
      if (core) return core[1];
      return null;
    },
  };
  return api;
}

/** The registry lives on `window`: plugin bundles and the SPA share one object. */
export function registry(): ModuleRegistry {
  if (!window.__neurocad_modules__) {
    window.__neurocad_modules__ = createRegistry();
  }
  return window.__neurocad_modules__;
}

/** What a module's entry file or plugin bundle calls. */
export function installModule(module: ModuleUi): void {
  registry().install(module);
}

/** Match a location against the registered routes (static segments and ``:param``). */
export function matchModulePage(pathname: string): ModuleMatch | null {
  // Сначала — замены экранов ядра (модуль объявил replaces): если модуль
  // заменил страницу ядра, именно его экран здесь и рисуется.
  for (const [pattern, ov] of Object.entries(registry().pageOverrides())) {
    const params = matchPath(pattern, pathname);
    if (params) return { page: registry().pageOverride(pattern)!.page, params };
  }
  for (const [pattern, page] of Object.entries(registry().pages())) {
    const params = matchPath(pattern, pathname);
    if (params) return { page, params };
  }
  // Модуль со своим экраном (`/coder`, `/writer`, …): его карточка в навигаторе
  // открывается по /core/<модуль>/<navId>, а экран зарегистрирован на своём
  // пути /<модуль>. Показываем тот же экран, передав navId карточки.
  const alias = /^\/core\/([^/]+)\/(\d+)(?:\/(.*))?$/.exec(pathname);
  if (alias) {
    const page = registry().entryPage(alias[1]);
    if (page) {
      const params: Record<string, string> = { navId: alias[2] };
      if (alias[3]) params.rest = alias[3];
      return { page, params };
    }
  }
  return null;
}

function matchPath(pattern: string, pathname: string): Record<string, string> | null {
  const want = pattern.split("/").filter(Boolean);
  const got = pathname.split("/").filter(Boolean);
  // последний сегмент вида :slug* — «остаток пути» (несколько сегментов),
  // напр. /blog/:slug* ловит slug со слешами: 20261216/011129
  const rest = want.length > 0 && want[want.length - 1].endsWith("*");
  const fixed = rest ? want.slice(0, -1) : want;
  if (rest ? got.length < fixed.length : got.length !== fixed.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < fixed.length; i += 1) {
    const segment = fixed[i];
    if (segment.startsWith(":")) {
      params[segment.slice(1)] = decodeURIComponent(got[i]);
    } else if (segment !== got[i]) {
      return null;
    }
  }
  if (rest) {
    const name = want[want.length - 1].slice(1, -1);
    params[name] = got.slice(fixed.length).map((s) => decodeURIComponent(s)).join("/");
  }
  return params;
}

/** Renders a module screen with the card id it was opened for. */
export function renderEntry(match: ModuleMatch) {
  return createElement(match.page, { navId: Number(match.params.navId), params: match.params });
}

/** Registered routes, for tests and debugging. */
export function modulePaths(): string[] {
  return Object.keys(registry().pages());
}

export function resetModules(): void {
  window.__neurocad_modules__ = createRegistry();
}

// ---------------------------------------------------------------------------
// Screens stored inside a module folder: <root>/core/<module>/front/entry.tsx
//
// Vite resolves these globs at build time: copying a module folder into the
// project and rebuilding is enough — there is no list to maintain. The entry
// itself calls installModule(...) with the routes it owns (its default export
// is offered as `Page`). The SPA publishes installModule on window before the
// app renders (see main.tsx).
//
// Два корня модулей:
//   • ``~/app/core`` — проект (проект сам решает, какие папки лежат рядом);
//   • ``@assistent/app/core`` — бесплатная библиотека assistent; проекты на
//     её основе определяют alias ``@assistent`` (остальные — на несуществующий
//     путь, тогда этот glob ничего не добавляет).
// ---------------------------------------------------------------------------
// ~/ is the project root (the project's vite.config aliases it): modules
// live there in app/core/<module>/front/entry.tsx, outside this package.
const bundled = Object.assign(
  import.meta.glob('~/app/core/*/front/entry.{tsx,ts,jsx,js}', { eager: true }),
  import.meta.glob('@assistent/app/core/*/front/entry.{tsx,ts,jsx,js}', { eager: true }),
);

/** Screen files found at build time — handy for diagnostics and tests. */
export const bundledEntries: string[] = Object.keys(bundled);

// Visible in the browser console and in tests: which screens were compiled in.
(globalThis as { __neurocadScreens?: string[] }).__neurocadScreens = bundledEntries;

/** The module a screen file belongs to: ``.../core/<name>/front/entry.tsx``. */
export function folderModule(path: string): string | null {
  const parts = path.split("/");
  const core = parts.lastIndexOf("core");
  return core >= 0 && parts.length > core + 2 ? parts[core + 1] : null;
}

/** Модуль, которому принадлежит текущий путь (для шестерёнки «Настройки»). */
export function moduleForPath(pathname: string): string | null {
  return registry().moduleForPath(pathname);
}
