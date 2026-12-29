// neurocad_dev/front/src/components/Layout.tsx
//
// Оболочка продукта в духе VS Code: всё умещается в окно браузера.
//   ┌ topbar: бренд | заголовок раздела | пользователь/Войти ┐
//   ├ sidebar (меню) │ main (скроллится внутри) │ chat-dock ┤
//   └ statusbar: контекст страницы | © · правовые ссылки · контакты ┘
//
// Заголовок раздела живёт в шапке (по маршруту), а подсказки страниц
// (пространство, права, количество) — в строке контекста статусбара.

import { useEffect, useMemo, useState, type PropsWithChildren } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "@/lib/auth";
import {
  chatDockOpen,
  chatDockSuppressed,
  subscribeChatDock,
  setChatDockOpen,
  subscribeChatDockSuppressed,
  toggleChatDock,
} from "@/lib/chatdock";
import { StatusProvider } from "@/lib/status";
import { useSidebarLayout } from "@/lib/layoutPrefs";
import {
  catalogMenuPath,
  catalogNavIdFromPath,
  catalogPageFromPath,
  catalogSidebar,
  flattenCatalog,
  subscribeCatalogSidebar,
  type CatalogBranch,
  type CatalogSidebar,
} from "@/lib/catalog";
import {
  activeWebappNavId,
  loadWebappMenu,
  menuPath,
  webappMenuCached,
  type WebappMenuItem,
} from "@/lib/webappMenu";
import { Avatar, Badge } from "./ui";
import {
  IconGrid,
  IconFile,
  IconKey,
  IconModules,
  IconLogout,
  IconShield,
  IconSliders,
  IconUsers,
  IconSettings,
  IconCard,
  IconChat,
  IconUser,
} from "./icons";
import { AppFooter, StatusBar } from "./Footer";
import { registry, moduleForPath } from "@/lib/modules";
import { api, type NavNode } from "@/lib/api";
import { ChatDock } from "./ChatDock";
import { htmlPageInstance, subscribeHtmlPageInstance } from "@/lib/htmlPageInstance";
import { NavPropsDialog } from "./NavPropsDialog";

function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 12h5l2.5-6 4 12L18 12h2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

type MenuItem = {
  to: string;
  label: string;
  icon: React.ReactNode;
  end?: boolean;
  absolute?: boolean;
  depth?: number;
  /** ссылка на серверную страницу (полная навигация, не SPA-маршрут) */
  external?: boolean;
  /** действие по клику (пункт-кнопка, не ссылка): напр. «Выйти из приложения» */
  onClick?: () => void;
};

/** Заголовок раздела в шапке — по адресу (VS Code: заголовок активной вкладки). */
function sectionTitle(pathname: string): string {
  if (pathname === "/" || pathname === "") return "Навигатор";
  if (pathname.startsWith("/modules")) return "Модули";
  // /core/webapp/<navId>/<раздел> — системные разделы экземпляра webapp
  const webapp = /^\/core\/webapp\/(\d+)(?:\/([^/]+))?/.exec(pathname);
  if (webapp) {
    const section = webapp[2] ?? "";
    if (section === "users") return "Пользователи";
    if (section === "roles") return "Роли";
    if (section === "settings") return "Настройки";
    if (section === "profile") return "Профиль";
    if (section === "overview") return "Обзор";
    if (section === "auth") return "Авторизация";
    if (section === "mail") return "Почта";
    if (section === "llm") return "LLM";
    if (section === "legal") return "Legal";
    if (section === "domains") return "Домены";
    if (section === "chat") return "Чат";
    if (!section) return "Навигатор";
    return section;
  }
  if (pathname.startsWith("/overview")) return "Обзор";
  if (pathname.startsWith("/users")) return "Пользователи";
  if (pathname.startsWith("/roles")) return "Роли";
  if (pathname.startsWith("/settings")) return "Настройки";
  if (pathname.startsWith("/profile")) return "Профиль";
  const core = /^\/core\/([^/]+)\//.exec(pathname);
  if (core) {
    const name = decodeURIComponent(core[1]);
    if (name === "blog") return "Блог";
    if (name === "catalog") return "Каталог страниц";
    if (name === "webapp") return "WebApp";
    try {
      const regTitle = registry().titles()[name];
      if (regTitle) return regTitle;
    } catch {
      /* registry not ready */
    }
    return name.charAt(0).toUpperCase() + name.slice(1);
  }
  if (pathname.startsWith("/legal/")) return "Документы";
  // настройки модуля: /module/<module>/settings
  if (/^\/module\/[^/]+\/settings\/?/.test(pathname)) return "Настройки модуля";
  // экран модуля с собственным путём (например, /generator)
  try {
    const modTitle = registry().routeTitle(pathname);
    if (modTitle) return modTitle;
  } catch {
    /* registry not ready */
  }
  return "";
}

export function Layout({ children, "data-guest": dataGuest }: PropsWithChildren & { "data-guest"?: boolean }) {
  const { user, config, isAdmin, logout } = useAuth();
  const isGuestUser = !user;
  // чат-ассистент (техподдержка) гостю: настройка chat.guest_chat
  const guestChat = isGuestUser && Boolean(config?.chatGuestEnabled);
  const navigate = useNavigate();
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);
  const [status, setStatus] = useState("");
  // меню: ширина (ручка) и видимость (кнопка в шапке) — как боковая панель VS Code
  const sidebar = useSidebarLayout();
  const showSidebar = !sidebar.hidden;
  const [chatOpen, setChatOpen] = useState(chatDockOpen);
  useEffect(() => subscribeChatDock(setChatOpen), []);
  const [chatSuppressed, setChatSuppressed] = useState<boolean>(() => chatDockSuppressed());
  useEffect(() => {
    const unsub = subscribeChatDockSuppressed(setChatSuppressed);
    setChatSuppressed(chatDockSuppressed());
    return unsub;
  }, []);

  async function doLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  // Меню экземпляра webapp: объявляется модулем (/webapp/meta), одинаково
  // для всех экземпляров; в пути подставляется navId активного экземпляра
  // (0 — корневой webapp платформы). Если открыт «вход в дочернее приложение»
  // (сессия админа экземпляра, user.navId > 0) — активен именно этот экземпляр.
  const enteredWebappNavId = Number((user as { navId?: number } | null)?.navId || 0) || 0;
  const webappNavId = enteredWebappNavId > 0 ? enteredWebappNavId : activeWebappNavId(location.pathname);
  const [webappMenu, setWebappMenu] = useState<WebappMenuItem[]>(() => webappMenuCached());
  useEffect(() => {
    let alive = true;
    void loadWebappMenu().then((items) => {
      if (alive) setWebappMenu(items);
    });
    return () => {
      alive = false;
    };
  }, []);

  const inWebapp = useMemo(() => {
    // экран внутри конкретного webapp-экземпляра: /core/webapp/<id>/...
    return /^\/core\/webapp\/\d+/.test(location.pathname);
  }, [location.pathname]);

  // Все модули из /api/menu: key, title, path, icon, inMenu и hasSettings.
  // hasSettings — у модуля есть блок настроек (SETTINGS в module.py) →
  // на экране модуля внизу сайдбара шестерёнка.
  // menu — объявление индивидуального левого меню экрана-экземпляра модуля
  // (MENU в module.py), с подстановкой :navId.
  type ModMenuDecl = { key?: string; title?: string; path?: string; icon?: string; end?: boolean; admin?: boolean };
  const [allModules, setAllModules] = useState<
    { key: string; title: string; path: string; icon?: string; inMenu?: boolean; hasSettings?: boolean; menu?: ModMenuDecl[] }[]
  >([]);
  // Меню гостя: посадочные страницы (HTML-страницы со slug), когда навигатор
  // гостю выключен (app.guest_nav=false). Без «Навигатора».
  const [guestMenu, setGuestMenu] = useState<{ key: string; title: string; path: string; icon?: string }[]>([]);
  useEffect(() => {
    if (!isAdmin && !isGuestUser) return;
    let alive = true;
    api
      .menu()
      .then((res) => {
        if (!alive) return;
        if (isAdmin) {
          const items = (res.items ?? []).filter((i) => i.key !== "navigator");
          setAllModules(
            items.map((i) => ({
              key: i.key, title: i.title, path: i.path, icon: i.icon,
              inMenu: i.inMenu, hasSettings: i.hasSettings,
              menu: (i as { menu?: ModMenuDecl[] }).menu,
            })),
          );
        }
        setGuestMenu((res.guest ?? []).map((i) => ({ key: i.key, title: i.title, path: i.path, icon: i.icon })));
      })
      .catch(() => {
        /* меню модулей необязательно */
      });
    return () => {
      alive = false;
    };
  }, [isAdmin, isGuestUser]);
  const moduleMenu = useMemo(() => allModules.filter((i) => i.inMenu), [allModules]);

  // Экземпляр модуля в адресе: /core/<module>/<navId>[/...]
  const instMatch = /^\/core\/([^/]+)\/(\d+)(?:\/|$)/.exec(location.pathname);
  const instModule = instMatch ? decodeURIComponent(instMatch[1]) : null;
  const instNavId = instMatch ? Number(instMatch[2]) : null;

  // Экран каталога страниц перехватывает левое меню: «Навигатор» +
  // пункт-название каталога с деревом страниц этого экземпляра.
  const catalogNavId = catalogNavIdFromPath(location.pathname);
  const [catalog, setCatalog] = useState<CatalogSidebar>(() => catalogSidebar());
  useEffect(() => subscribeCatalogSidebar(setCatalog), []);

  // Экземпляр «Блог» (/core/blog/<id>): если карточка не входит
  // в каталог (сирота) — у страницы нет левого меню, а «Настройки» внизу
  // сайдбара открывают свойства карточки (NavPropsDialog).
  const [hpInst, setHpInst] = useState(() => htmlPageInstance());
  useEffect(() => subscribeHtmlPageInstance(setHpInst), []);
  const orphanHtml =
    instModule === "blog" && instNavId !== null && hpInst?.navId === instNavId && hpInst.catalogNavId === null;
  const [orphanNode, setOrphanNode] = useState<NavNode | null>(null);
  const [cardProps, setCardProps] = useState<NavNode | null>(null);
  useEffect(() => {
    setOrphanNode(null);
    if (!orphanHtml || instNavId === null) return;
    let alive = true;
    api
      .navNode(instNavId)
      .then((n) => {
        if (alive) setOrphanNode(n);
      })
      .catch(() => {
        /* карточка могла исчезнуть — пункт «Настройки» не покажем */
      });
    return () => {
      alive = false;
    };
  }, [orphanHtml, instNavId]);

  const menu = useMemo<MenuItem[]>(() => {
    const iconFor = (key?: string) => {
      switch (key) {
        case "grid": return <IconGrid size={16} />;
        case "users": return <IconUsers size={16} />;
        case "key": return <IconKey size={16} />;
        case "sliders": return <IconSliders size={16} />;
        case "user": return <IconUsers size={16} />;
        case "shield": return <IconShield size={16} />;
        case "file": case "page": case "doc": return <IconFile size={16} />;
        default: return <IconGrid size={16} />;
      }
    };
    // Суперадмин: единое меню приложения — одинаковое в Навигаторе и во всех
    // разделах (Авторизация, Почта, LLM, Чат, Legal, Домены, Модули, ...).
    // Вход в дочернее приложение (enteredWebappNavId) — пункт «Выйти из приложения».
    // Меню — данные (APP_MENU) + правки/добавления от модулей (registry().menu()):
    // модуль может переименовать/перенаправить пункт или добавить свой.
    if (isAdmin) {
      const base = webappNavId;
      const modMenu = registry().menu();
      const coreMenu: { key: string; title: string; path: string; icon: string; end?: boolean }[] = [
        { key: "navigator", title: "Навигатор", path: "/", icon: "grid", end: true },
        { key: "overview", title: "Обзор", path: "/core/webapp/:navId/overview", icon: "shield", end: true },
        { key: "users", title: "Пользователи", path: "/core/webapp/:navId/users", icon: "users" },
        { key: "roles", title: "Роли", path: "/core/webapp/:navId/roles", icon: "key" },
        { key: "auth", title: "Авторизация", path: "/core/webapp/:navId/auth", icon: "shield" },
        { key: "modules", title: "Модули", path: "/modules", icon: "modules" },
        { key: "mail", title: "Почта", path: "/core/webapp/:navId/mail", icon: "file" },
        { key: "llm", title: "LLM", path: "/core/webapp/:navId/llm", icon: "sliders" },
        { key: "chat", title: "Чат", path: "/core/webapp/:navId/chat", icon: "chat" },
        { key: "legal", title: "Legal", path: "/core/webapp/:navId/legal", icon: "file" },
        { key: "domains", title: "Домены", path: "/core/webapp/:navId/domains", icon: "grid" },
      ];
      const iconForMenu = (key?: string) => {
        switch (key) {
          case "grid": return <IconGrid size={16} />;
          case "users": return <IconUsers size={16} />;
          case "key": return <IconKey size={16} />;
          case "sliders": return <IconSliders size={16} />;
          case "user": return <IconUsers size={16} />;
          case "shield": return <IconShield size={16} />;
          case "modules": return <IconModules size={16} />;
          case "chat": return <IconChat size={16} />;
          case "file": case "page": case "doc": return <IconFile size={16} />;
          default: return <IconGrid size={16} />;
        }
      };
      const toItem = (it: { key: string; title: string; path: string; icon?: string; end?: boolean }): MenuItem => ({
        to: it.key === "navigator" ? "/?nav=1" : (it.path.includes(":navId") ? it.path.replace(":navId", String(base)) : it.path),
        label: it.title,
        icon: iconForMenu(it.icon),
        end: it.end,
      });
      // правки пунктов от модулей (title/path/icon)
      const patched = coreMenu.map((it) => {
        const patch = modMenu.items[it.key];
        if (!patch) return it;
        return { ...it, ...(patch.title ? { title: patch.title } : {}), ...(patch.path ? { path: patch.path } : {}), ...(patch.icon ? { icon: patch.icon } : {}) };
      });
      // добавленные модулями пункты: вставляем после указанного ключа (или в конец)
      const added = modMenu.add.filter((m) => m.admin !== false);
      const result: typeof coreMenu = [];
      for (const it of patched) {
        result.push(it);
        for (const add of added) {
          if (add.after === it.key) result.push({ key: add.key, title: add.title, path: add.path, icon: add.icon ?? "grid" });
        }
      }
      for (const add of added) {
        if (!result.some((r) => r.key === add.key)) {
          result.push({ key: add.key, title: add.title, path: add.path, icon: add.icon ?? "grid" });
        }
      }
      const appItems: MenuItem[] = result.map(toItem);
      if (enteredWebappNavId > 0) {
        appItems.push({
          to: "#exit-webapp",
          label: "Выйти из приложения",
          icon: <IconLogout size={16} />,
          onClick: () => {
            void api.webappExit().finally(() => window.location.assign("/?nav=1"));
          },
        });
      }
      // экран каталога (и экран модуля) — у них своё меню: у каталога —
      // страницы из его папки + пункты из настроек экземпляра. Пусть решает
      // ветка ниже (общая, не-админская), даже у суперадмина.
      if (catalogNavId !== null || catalog) {
        // меню каталога строим ниже
      } else if (instModule && instModule !== "webapp" && instNavId !== null) {
        // пусть решает ветка ниже (меню модуля)
      } else {
        return appItems;
      }
    }
    if (inWebapp) {
      const mapped = webappMenu
        .filter((item) => !item.admin || isAdmin)
        .map((item) => ({
          to: item.key === "navigator" ? "/?nav=1" : menuPath(item, webappNavId),
          label: item.title,
          icon: iconFor(item.icon),
          end: item.end,
          key: item.key,
        }));
      const nav = mapped.filter((m) => m.key === "navigator");
      const rest = mapped.filter((m) => m.key !== "navigator");
      return [...nav, ...rest];
    }
    // Гость: «Навигатор» первым пунктом + список посадочных страниц.
    // Исключение — открыт каталог (catalog/catalogNavId): его дерево важнее
    // списка посадочных, в т.ч. для гостя (ниже строится меню каталога).
    if (isGuestUser && guestMenu.length > 0 && catalogNavId === null && !catalog) {
      return [
        { to: "/?nav=1", label: "Навигатор", icon: <IconGrid size={16} />, end: true },
        { to: "/tariffs", label: "Тарифы", icon: iconFor("card") },
        ...guestMenu.map((g) => ({
          to: g.path,
          label: g.title,
          icon: iconFor(g.icon),
        })),
      ];
    }
    const items: MenuItem[] = [
      { to: "/?nav=1", label: "Навигатор", icon: <IconGrid size={16} />, end: true },
    ];
    // «Модули» — не для гостя (это служебный каталог модулей, только вошедшим)
    if (!isGuestUser && !isAdmin) {
      items.push({ to: "/modules", label: "Модули", icon: <IconModules size={16} /> });
    }
    if (catalogNavId !== null || catalog) {
      // перехват меню каталогом: «Навигатор» + дерево страниц (название
      // каталога — это заголовок страницы в топбаре, в меню его не дублируем).
      // Текст каталога может быть и на ЧПУ статьи (/blog/<slug>) — тогда
      // catalogNavId из адреса не извлекается, смотрим на состояние каталога.
      const nav: MenuItem = { to: "/?nav=1", label: "Навигатор", icon: <IconGrid size={16} />, end: true };
      if (!catalog) return [nav];
      const treeItems: MenuItem[] = flattenCatalog(catalog.tree).map((b) => ({
        // страница со slug — её ЧПУ (/blog/<slug>), иначе — экран каталога
        to: b.slug
          ? `/blog/${b.slug}`
          : b.navId
            ? `/core/catalog/${catalog.navId}/page/${b.navId}`
            : `/core/catalog/${catalog.navId}`,
        label: b.title,
        // иконка как у пункта «Документация» — иконка файла
        icon: <IconFile size={16} />,
        absolute: true,
        depth: b.depth,
      } as MenuItem & { depth?: number }));
      // Меню leftsidebar настраивается в Настройках каталога (вкладка «Меню
      // (leftsidebar)»): строка «Страницы каталога» разворачивается в дерево
      // страниц, остальные — пункты со slug (страница /blog/<slug> или
      // путь с «/»). Без настроек — как раньше: только дерево страниц.
      const cfg = catalog.menu;
      if (!cfg || cfg.length === 0) return [{ ...nav }, ...treeItems];
      const out: MenuItem[] = [{ ...nav }];
      for (const it of cfg) {
        if (!it.enabled) continue;
        if (it.key === "pages") out.push(...treeItems);
        else
          out.push({
            to: catalogMenuPath(it.slug),
            label: it.title || it.slug,
            icon: <IconFile size={16} />,
            absolute: true,
          });
      }
      return out;
    }
    if (instModule && instModule !== "webapp" && instNavId !== null) {
      // «Блог»: если связана с каталогом — экран каталога открывается
      // сам (со своим меню); если нет — левого меню нет вообще.
      if (instModule === "blog") return [];
      // Экран экземпляра модуля (/core/<module>/<navId>): левое меню своё у
      // каждого модуля — объявленное им (MENU в module.py, :navId подставляется
      // номером экземпляра). Не объявлено — только «Навигатор» (выход).
      const nav: MenuItem = { to: "/?nav=1", label: "Навигатор", icon: <IconGrid size={16} />, end: true };
      const decl = allModules.find((m) => m.key === instModule)?.menu ?? [];
      const extra: MenuItem[] = decl
        .filter((it) => (!it.admin || isAdmin) && it.key !== "navigator" && it.path)
        .map((it) => ({
          to: String(it.path).replace(":navId", String(instNavId)),
          label: String(it.title || it.key || ""),
          icon: iconFor(it.icon),
          end: Boolean(it.end),
        }));
      return [nav, ...extra];
    }
    return items;
  }, [isAdmin, isGuestUser, inWebapp, webappMenu, webappNavId, enteredWebappNavId, catalogNavId, catalog, instModule, instNavId, allModules, guestMenu]);

  // заголовок страницы в топбаре: на экране каталога — название экземпляра
  // (из свойств карточки, напр. «Что я умею»), иначе — по разделу
  // статья «Блога» (/core/blog/<id>): в топбаре — её название (а не «Блог»)
  const blogArticleTitle =
    instModule === "blog" && instNavId !== null && hpInst?.navId === instNavId && hpInst.name
      ? hpInst.name
      : "";
  // открытая страница каталога (/core/catalog/<id>/page/<pageNavId>): название
  // страницы (из дерева каталога), а не название каталога
  const catalogPageId = catalogPageFromPath(location.pathname);
  const catalogPageTitle = (() => {
    if (catalogPageId === null) return "";
    const stack = [...(catalog?.tree ?? [])];
    while (stack.length > 0) {
      const b = stack.shift();
      if (!b) continue;
      if (b.navId === catalogPageId) return b.title || "";
      if (b.children) stack.push(...b.children);
    }
    return "";
  })();
  const title =
    blogArticleTitle ||
    catalogPageTitle ||
    (catalog?.title && (catalogNavId !== null || location.pathname.startsWith("/blog/"))
      ? catalog.title
      : sectionTitle(location.pathname));

  // Текущий модуль: экран модуля (/mail, /crm…), карточка (/core/<module>/<id>)
  // или экран модуля-пункта меню. Если у него объявлен блок настроек — внизу
  // сайдбара появляется «Настройки» (шестерёнка, как в VS Code).
  const currentModule = useMemo(() => {
    const settingsModule = /^\/module\/([^/]+)\/settings\/?$/.exec(location.pathname);
    if (settingsModule) return decodeURIComponent(settingsModule[1]);
    const byPage = moduleForPath(location.pathname);
    if (byPage) return byPage;
    const card = /^\/core\/([^/]+)\/\d+/.exec(location.pathname);
    if (card && card[1] !== "webapp") return card[1];
    for (const mod of allModules) {
      if (mod.path && mod.path !== "/" && (location.pathname === mod.path || location.pathname.startsWith(mod.path + "/"))) {
        return mod.key;
      }
    }
    return null;
  }, [location.pathname, allModules]);
  const moduleSettings = useMemo(() => {
    if (!currentModule) return null;
    const mod = allModules.find((m) => m.key === currentModule);
    if (!mod || !mod.hasSettings) return null;
    return { module: currentModule, title: mod.title };
  }, [currentModule, allModules]);
  // «Настройки» внизу сайдбара: внутри модуля — строго настройки этого модуля
  // (если модуль их объявил; иначе пункта нет). Настройки всего приложения —
  // только вне модулей (в «Навигаторе» и на служебных страницах).
  // «Настройки» внизу сайдбара: суперадмин — настройки приложения, обычный
  // пользователь — свои (тема). Внутри модуля (со своими настройками) —
  // шестерёнка модуля, как было.
  const appSettingsLink = currentModule === null;

  return (
    <StatusProvider value={setStatus}>
      <div className="app-shell" data-guest={dataGuest || undefined}>
        <header className="topbar">
          <button
            type="button"
            className="menu-toggle"
            aria-label={sidebar.hidden ? "Показать меню" : "Скрыть меню"}
            title={sidebar.hidden ? "Показать меню" : "Скрыть меню"}
            aria-pressed={!sidebar.hidden}
            onClick={() => {
              // на узком экране (drawer-режим) — обычный drawer,
              // на широком — скрыть/показать колонку меню
              if (window.matchMedia("(max-width: 960px)").matches) {
                // на узком экране меню и чат — два оверлея: открываем меню —
                // закрываем чат, чтобы они не перекрывали друг друга
                setDrawer((open) => {
                  if (!open) setChatDockOpen(false);
                  return !open;
                });
              } else sidebar.setHidden(!sidebar.hidden);
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
            </svg>
          </button>
          <NavLink to="/" className="brand">
            <BrandMark />
            <span className="brand-name">{config?.appTitle ?? "neurocad-dev"}</span>
          </NavLink>
          {title ? (
            <span className="topbar-title" aria-current="page">
              {title}
            </span>
          ) : null}

          <div className="topbar-user">
            {user ? (
              <NavLink to="/tariffs" className="btn btn-ghost btn-sm" title="Тарифы и цены">
                Тарифы
              </NavLink>
            ) : null}
            {/* «Чат» — просто текст, в одном блоке с пользователем/Войти.
                На экране полноэкранного чата (/assistent) кнопка не нужна. */}
            {/* «Чат» — чат поддержки: доступен всем (гостю, пользователю, админу).
                Ключ LLM — по пользователю (свой ключ в модуле «LLM», иначе системный). */}
            {chatSuppressed ? null : (
              <button
                type="button"
                className={`topbar-chat${chatOpen ? " is-open" : ""}`}
                onClick={() => {
                  // на узком экране: открываем чат — закрываем меню-дровер
                  if (window.matchMedia("(max-width: 960px)").matches && !chatOpen) setDrawer(false);
                  toggleChatDock();
                }}
                aria-pressed={chatOpen}
                title={chatOpen ? "Свернуть чат" : "Открыть чат"}
              >
                Чат
              </button>
            )}
            {user ? (
              <div className="topbar-account">
                <NavLink to="/profile" className="topbar-profile" title="Профиль">
                  <Avatar name={user.profile.displayName || user.username} />
                  <div className="username" style={{ lineHeight: 1.25 }}>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>{user.profile.displayName || user.username}</div>
                    <div className="faint" style={{ fontSize: 11.5 }}>
                      {user.role === "admin" ? "администратор" : "пользователь"}
                    </div>
                  </div>
                  {user.isVerified ? null : (
                    <span className="hide-sm">
                      <Badge kind="warn">не подтверждён</Badge>
                    </span>
                  )}
                </NavLink>
                <button className="btn btn-ghost btn-sm" onClick={doLogout} title="Выйти">
                  <IconLogout size={16} />
                  <span className="hide-sm" style={{ marginLeft: 6 }}>Выйти</span>
                </button>
              </div>
            ) : (
              <div className="row" style={{ gap: 6, alignItems: "center" }}>
                <NavLink to="/tariffs" className="btn btn-ghost btn-sm" title="Тарифы и цены">
                  Тарифы
                </NavLink>
                <NavLink to="/login" className="btn btn-primary btn-sm" title="Войти">
                  Войти
                </NavLink>
              </div>
            )}
          </div>
        </header>

        <div
          className={`shell-body${showSidebar ? "" : " sidebar-collapsed"}`}
          style={{ ["--sidebar-w" as string]: `${sidebar.width}px` }}
        >
          <aside className={`sidebar ${drawer ? "sidebar-open" : ""}`} aria-label="Меню">
            <nav className="sidebar-nav">
              {menu.map((item) =>
                item.onClick ? (
                  <button
                    key={item.to + item.label}
                    type="button"
                    className="sidebar-link"
                    onClick={() => {
                      setDrawer(false);
                      item.onClick?.();
                    }}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ) : item.external ? (
                  <a
                    key={item.to + item.label}
                    href={item.to}
                    className="sidebar-link"
                    onClick={() => setDrawer(false)}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </a>
                ) : (
                <NavLink
                  key={item.to + item.label}
                  to={item.to}
                  end={item.absolute ? false : item.end}
                  className={({ isActive }) => `sidebar-link${isActive || (item.absolute && location.pathname === item.to) ? " active" : ""}${item.absolute ? " sidebar-tree-link" : ""}`}
                  style={item.depth ? { paddingLeft: 10 + item.depth * 14 } : undefined}
                  onClick={() => setDrawer(false)}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </NavLink>
                ),
              )}
            </nav>
            {/* Мобильное меню (аккордеон, drawer на узком экране): в него
                попадают и элементы горизонтального (верхнего) меню — «Чат»,
                «Войти» / профиль и «Выйти», — чтобы всё было в одном месте.
                На широком экране блок скрыт (они и так в топбаре). */}
            <nav className="sidebar-nav sidebar-nav-mobile" aria-label="Мобильное меню">
              {user ? (
                <NavLink to="/tariffs" className="sidebar-link" onClick={() => setDrawer(false)}>
                  <IconCard size={16} />
                  <span>Тарифы</span>
                </NavLink>
              ) : null}
              {!chatSuppressed ? (
                <button
                  type="button"
                  className="sidebar-link"
                  onClick={() => {
                    setDrawer(false);
                    setChatDockOpen(true);
                  }}
                >
                  <IconChat size={16} />
                  <span>Чат</span>
                </button>
              ) : null}
              {user ? (
                <>
                  <NavLink
                    to="/profile"
                    className={({ isActive }) => `sidebar-link${isActive ? " active" : ""}`}
                    onClick={() => setDrawer(false)}
                  >
                    <IconUser size={16} />
                    <span>Профиль</span>
                  </NavLink>
                  <button
                    type="button"
                    className="sidebar-link"
                    onClick={() => {
                      setDrawer(false);
                      void doLogout();
                    }}
                  >
                    <IconLogout size={16} />
                    <span>Выйти</span>
                  </button>
                </>
              ) : (
                <NavLink
                  to="/login"
                  className={({ isActive }) => `sidebar-link${isActive ? " active" : ""}`}
                  onClick={() => setDrawer(false)}
                >
                  <IconUser size={16} />
                  <span>Войти</span>
                </NavLink>
              )}
            </nav>
            {orphanHtml && orphanNode?.canEdit ? (
              <div className="sidebar-foot">
                <button
                  type="button"
                  className="sidebar-link"
                  title="Свойства карточки"
                  onClick={() => setCardProps(orphanNode)}
                >
                  <IconSettings size={16} />
                  <span>Настройки</span>
                </button>
              </div>
            ) : moduleSettings || appSettingsLink ? (
              <div className="sidebar-foot">
                {/* Настройки — всегда внизу сайдбара. В модуле — строго настройки
                    этого модуля; вне модулей (Навигатор) — настройки приложения. */}
                {moduleSettings ? (
                  <NavLink
                    // настройки экземпляра: внутри /core/<module>/<id> — с ?nav_id=<id>
                    to={
                      `/module/${encodeURIComponent(moduleSettings.module)}/settings` +
                      (instNavId !== null && instModule === moduleSettings.module ? `?nav_id=${instNavId}` : "")
                    }
                    className={({ isActive }) => `sidebar-link${isActive ? " active" : ""}`}
                    title={`Настройки модуля «${moduleSettings.title}»`}
                    onClick={() => setDrawer(false)}
                  >
                    <IconSettings size={16} />
                    <span>Настройки</span>
                  </NavLink>
                ) : appSettingsLink ? (
                  <NavLink
                    to={menuPath({ key: "settings", title: "Настройки", path: "/core/webapp/:navId/settings" }, webappNavId)}
                    className={({ isActive }) => `sidebar-link${isActive ? " active" : ""}`}
                    title="Настройки сайта"
                    onClick={() => setDrawer(false)}
                  >
                    <IconSliders size={16} />
                    <span>Настройки</span>
                  </NavLink>
                ) : null}
              </div>
            ) : null}
            {showSidebar ? (
              <div
                className="sidebar-resizer"
                role="separator"
                aria-orientation="vertical"
                aria-label="Ширина меню"
                title="Потяните, чтобы изменить ширину меню"
                onPointerDown={sidebar.startDrag}
              />
            ) : null}
          </aside>
          {drawer ? <div className="sidebar-backdrop" onClick={() => setDrawer(false)} /> : null}

          <div className="shell-main">
            <div className="shell-content">
              <main className="main">{children}</main>
              <ChatDock />
              {/* Statusbar — строка контекста внизу контента (поверх нижнего края
                  main+чата, над подвалом): занимает ту самую полосу под подсказкой,
                  может заходить под панель чата — это нормально. */}
              <StatusBar text={status} />
            </div>
          </div>
        </div>

        <AppFooter />
      </div>
      {cardProps ? (
        <NavPropsDialog
          node={cardProps}
          onClose={() => setCardProps(null)}
          onSaved={() => {
            setCardProps(null);
            // свойства могли поменять имя/описание — перечитаем карточку
            if (instNavId !== null) {
              api
                .navNode(instNavId)
                .then((n) => setOrphanNode(n))
                .catch(() => undefined);
            }
            window.dispatchEvent(new Event("neurocad:htmlpage-changed"));
          }}
        />
      ) : null}
    </StatusProvider>
  );
}
