// neurocad_dev/front/src/lib/htmlPageInstance.ts
//
// Экземпляр модуля «HTML-страница» (/core/htmlpage/<navId>), открытый из
// Навигатора:
//   • если карточка связана с экземпляром «Каталог страниц» — экран каталога
//     открывается сам (редирект /core/catalog/<id>/page/<navId>), левое меню —
//     меню каталога (Layout перехватывает его по catalogSidebar);
//   • если не связана (сирота) — у страницы вообще нет левого меню, а
//     «Настройки» внизу сайдбара открывают свойства этой карточки.
//
// Экран htmlpage публикует сюда состояние, Layout читает.

export type HtmlPageInstance = {
  navId: number;
  /** экземпляр каталога, в который входит страница (null — не входит) */
  catalogNavId: number | null;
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

/** navId экземпляра htmlpage из адреса (/core/htmlpage/<navId>[/...]). */
export function htmlPageNavIdFromPath(pathname: string): number | null {
  const m = /^\/core\/htmlpage\/(\d+)(?:\/|$)/.exec(pathname);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}
