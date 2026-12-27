// neurocad_dev/front/src/lib/webappMenu.ts
//
// Меню экземпляра webapp: декларация пунктов у модуля (GET /webapp/meta).
// Одинаково для всех экземпляров; подставляется активный navId
// (0 — корневой webapp платформы, карточки у него нет).

export type WebappMenuItem = {
  key: string;
  title: string;
  path: string;
  icon?: string;
  end?: boolean;
  /** пункт только администратору экземпляра */
  admin?: boolean;
};

export const ROOT_NAV_ID = 0;

/** Запасная копия декларации — если /webapp/meta недоступен. */
export const WEBAPP_MENU_FALLBACK: WebappMenuItem[] = [
  { key: "navigator", title: "Навигатор", path: "/", icon: "grid", end: true },
  { key: "overview", title: "Обзор", path: "/core/webapp/:navId/overview", icon: "shield", admin: true },
  { key: "users", title: "Пользователи", path: "/core/webapp/:navId/users", icon: "users", admin: true },
  { key: "roles", title: "Роли", path: "/core/webapp/:navId/roles", icon: "key", admin: true },
  { key: "auth", title: "Авторизация", path: "/core/webapp/:navId/auth", icon: "shield", admin: true },
  { key: "modules", title: "Модули", path: "/modules", icon: "grid", admin: true },
  { key: "mail", title: "Почта", path: "/core/webapp/:navId/mail", icon: "file", admin: true },
  { key: "llm", title: "LLM", path: "/core/webapp/:navId/llm", icon: "sliders", admin: true },
  { key: "chat", title: "Чат", path: "/core/webapp/:navId/chat", icon: "chat", admin: true },
  { key: "legal", title: "Legal", path: "/core/webapp/:navId/legal", icon: "file", admin: true },
  { key: "domains", title: "Домены", path: "/core/webapp/:navId/domains", icon: "grid", admin: true },
  { key: "settings", title: "Настройки", path: "/core/webapp/:navId/settings", icon: "sliders", admin: true },
  { key: "profile", title: "Профиль", path: "/core/webapp/:navId/profile", icon: "user" },
];

let cached: WebappMenuItem[] | null = null;
let pending: Promise<WebappMenuItem[]> | null = null;

export function webappMenuCached(): WebappMenuItem[] {
  return cached ?? WEBAPP_MENU_FALLBACK;
}

/** Загрузить декларацию меню webapp (один раз, кешируется). */
export function loadWebappMenu(): Promise<WebappMenuItem[]> {
  if (cached) return Promise.resolve(cached);
  if (!pending) {
    pending = fetch("/api/webapp/meta", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: { menu?: WebappMenuItem[] }) => {
        cached = Array.isArray(data.menu) && data.menu.length ? data.menu : WEBAPP_MENU_FALLBACK;
        return cached;
      })
      .catch(() => {
        cached = WEBAPP_MENU_FALLBACK;
        return cached;
      });
  }
  return pending;
}

/** Подставить navId в путь пункта меню. */
export function menuPath(item: WebappMenuItem, navId: number): string {
  return item.path.replace(":navId", String(navId));
}

/** Какой экземпляр webapp открыт в адресе (/core/webapp/<navId>/...): 0 — корень. */
export function activeWebappNavId(pathname: string): number {
  const m = /^\/core\/webapp\/(\d+)(?:\/|$)/.exec(pathname);
  if (!m) return ROOT_NAV_ID;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 ? n : ROOT_NAV_ID;
}
