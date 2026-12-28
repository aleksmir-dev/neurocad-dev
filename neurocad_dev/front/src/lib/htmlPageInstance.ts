// neurocad_dev/front/src/lib/htmlPageInstance.ts
//
// Экземпляр модуля «Блог» (/core/blog/<navId>), открытый из
// Навигатора:
//   • если карточка связана с экземпляром «Каталог страниц» — экран каталога
//     открывается сам (редирект /core/catalog/<id>/page/<navId>), левое меню —
//     меню каталога (Layout перехватывает его по catalogSidebar);
//   • если не связана (сирота) — у страницы вообще нет левого меню, а
//     «Настройки» внизу сайдбара открывают свойства этой карточки.
//
// Экран блога публикует сюда состояние, Layout читает.

export type HtmlPageInstance = {
  navId: number;
  /** экземпляр каталога, в который входит страница (null — не входит) */
  catalogNavId: number | null;
  /** название статьи (заголовок в топбаре вместо «Блог») */
  name?: string;
};

let current: HtmlPageInstance | null = null;
const listeners = new Set<(state: HtmlPageInstance | null) => void>();

export function htmlPageInstance(): HtmlPageInstance | null {
  return current;
}

export function setHtmlPageInstance(state: HtmlPageInstance | null): void {
  current = state;
  for (const fn of listeners) fn(state);
}

export function subscribeHtmlPageInstance(fn: (state: HtmlPageInstance | null) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** navId экземпляра блога из адреса (/core/blog/<navId>[/...]). */
export function htmlPageNavIdFromPath(pathname: string): number | null {
  const m = /^\/core\/blog\/(\d+)(?:\/|$)/.exec(pathname);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}
