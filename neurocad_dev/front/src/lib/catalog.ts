// neurocad_dev/front/src/lib/catalog.ts
//
// Активный экземпляр «Каталога страниц»: когда открыт экран каталога
// (/core/catalog/<navId>[/page/:pageNavId]), левое меню перехватывается:
//   • один пункт — название каталога (у экземпляра своё), внутри — дерево страниц;
//   • «Навигатор» остаётся первым пунктом (выход из режима).
//
// Стор один на оболочку: CatalogScreen публикует сюда дерево, Layout читает.

export type CatalogBranch = {
  title: string;
  /** id карточки блога (сервер отдаёт snake_case, API-слой — camelCase) */
  navId?: number;
  /** slug страницы (для ЧПУ ссылки /blog/p/<slug>) */
  slug?: string;
  children?: CatalogBranch[];
};

import type { CatalogSidebarMenuItem } from "@/lib/api";

export type CatalogSidebar = {
  navId: number;
  title: string;
  canWrite: boolean;
  tree: CatalogBranch[];
  /** меню leftsidebar экрана каталога (настройка модуля catalog) */
  menu?: CatalogSidebarMenuItem[];
} | null;

/** Пункт меню со slug → путь: с «/» — как есть, иначе страница /blog/p/<slug>. */
export function catalogMenuPath(slug: string): string {
  const s = (slug || "").trim();
  if (!s) return "#";
  if (s.startsWith("/")) return s;
  return `/blog/p/${encodeURIComponent(s.replace(/^\/+/, ""))}`;
}

type Listener = (state: CatalogSidebar) => void;

let current: CatalogSidebar = null;
const listeners = new Set<Listener>();

export function catalogSidebar(): CatalogSidebar {
  return current;
}

export function setCatalogSidebar(state: CatalogSidebar): void {
  current = state;
  for (const fn of listeners) fn(state);
}

export function subscribeCatalogSidebar(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** navId открытого экземпляра каталога из адреса или null. */
export function catalogNavIdFromPath(pathname: string): number | null {
  const m = /^\/core\/catalog\/(\d+)(?:\/|$)/.exec(pathname);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** nav_id открытой страницы каталога (/core/catalog/<id>/page/<pageNavId>). */
export function catalogPageFromPath(pathname: string): number | null {
  const m = /^\/core\/catalog\/\d+\/page\/(\d+)/.exec(pathname);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Плоский список веток каталога для поиска по заголовку. */
export function flattenCatalog(branches: CatalogBranch[], depth = 0): (CatalogBranch & { depth: number })[] {
  const out: (CatalogBranch & { depth: number })[] = [];
  for (const b of branches) {
    out.push({ ...b, depth });
    if (b.children?.length) out.push(...flattenCatalog(b.children, depth + 1));
  }
  return out;
}
