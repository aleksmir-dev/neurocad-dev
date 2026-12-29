// neurocad_dev/front/src/lib/api.ts

// Everything lives on the same origin as the SPA.

export type Role = "admin" | "user";
export type CaptchaKind = "math" | "yandex" | "cloudflare" | "none";

export interface AuthMethodField {
  name: string;
  label: string;
  type: string;
}

/**
 * An auth method registered by a project module. The library renders what the
 * provider describes: a form for `kind: "password"`, a button for `kind: "oauth"`.
 */
export interface AuthMethod {
  name: string;
  title: string;
  description: string;
  kind: "password" | "oauth" | "miniapp";
  fields: AuthMethodField[];
  start_url: string | null;
  options?: Record<string, unknown>;
}

export interface Profile {
  displayName: string | null;
  phone: string | null;
  bio: string | null;
  locale: string;
  timezone: string;
  /** персональная стартовая страница (напр. /core/coder_client/64), пусто — по умолчанию */
  homePath?: string | null;
}

export interface Identity {
  provider: string;
  email: string | null;
  linkedAt: string | null;
}

export interface User {
  id: number;
  email: string;
  username: string;
  role: Role;
  /** экземпляр webapp, которому принадлежит пользователь (0 — корневой) */
  navId?: number;
  isActive: boolean;
  isVerified: boolean;
  hasPassword: boolean;
  identities: Identity[];
  createdAt: string | null;
  lastLoginAt: string | null;
  profile: Profile;
}

export interface PublicConfig {
  appTitle: string;
  env: string;
  registrationEnabled: boolean;
  emailVerificationRequired: boolean;
  passwordResetEnabled: boolean;
  captcha: CaptchaKind;
  captchaSiteKey: string | null;
  smtpConfigured: boolean;
  /** auth methods a project module registered (domain login, SMS, …) */
  providers: AuthMethod[];
  modules: { name: string; title: string }[];
  /** чат-ассистент (техподдержка) доступен гостю без входа */
  chatGuestEnabled?: boolean;
}

export type SettingType = "bool" | "str" | "text" | "int" | "choice";

export interface SettingDefinition {
  key: string;
  group: string;
  label: string;
  type: SettingType;
  choices: string[];
  secret: boolean;
  hint: string;
  overridden: boolean;
  default: string | number | boolean | null;
}

export interface SettingValue {
  value: string | number | boolean | null;
  hasValue: boolean;
  isDefault: boolean;
}

export interface SettingsPayload {
  // Flat names: `apiClient` maps snake_case to camelCase, which would mangle
  // setting keys such as `auth.password_min_length`.
  settingValues: Record<string, SettingValue>;
  settingDefinitions: SettingDefinition[];
  groups: Record<string, string>;
}

export type NavSpace = "personal" | "shared" | "all";
/** ``card`` opens a module page; ``folder`` is stepped into and holds cards. */
export type NavCardType = "card" | "folder";
/**
 * What the server may still return before ``neurocad-dev migrate`` rewrote the
 * legacy values (``module`` → ``card``, ``link`` → ``folder``).
 */
export function isFolder(type: NavCardType | string | null | undefined): boolean {
  return type === "folder" || type === "link";
}
export function isCard(type: NavCardType | string | null | undefined): boolean {
  return type === "card" || type === "module";
}

export interface NavNode {
  id: number;
  userId: number;
  parentId: number | null;
  module: string | null;
  cardType: NavCardType;
  name: string;
  description: string | null;
  icon: string | null;
  sortOrder: number;
  isShared: boolean;
  /** пространство (при space=all): "shared" — общее, "personal" — личное */
  space?: "shared" | "personal";
  /** домен ветки (п.13): домен 2/3 уровня открывает ветку как сайт */
  domain: string | null;
  domainStatus: string | null;
  domainCheckedAt?: string | null;
  sharedRootId: number | null;
  /** кастомный адрес карточки (slug): /blog/<slug> */
  slug?: string | null;
  config: Record<string, unknown>;
  canEdit: boolean;
  isOwner: boolean;
  children?: NavNode[];
  /** breadcrumbs from the root to this node, oldest first */
  path?: { id: number; name: string }[];
}

/** One entry of the "move to…" select. */
export interface NavFolder {
  id: number;
  name: string;
  depth: number;
}

export interface NavTree {
  space: NavSpace;
  spaces: NavSpace[];
  isGuest: boolean;
  items: NavNode[];
  /** домен ветки, если каталог открыт по Host (п.13) */
  domain?: string | null;
  rootId?: number | null;
  rootName?: string | null;
  /** стартовая карточка экземпляра webapp: что открывать на "/" его домена */
  landingNavId?: number | null;
  landingModule?: string | null;
}

export interface NavDomainInfo {
  navId?: number;
  domain: string | null;
  status: string | null;
  dns?: { type: string; name: string; value: string };
  checkedAt?: string | null;
  expected?: { type: string; name: string; value: string };
  found?: string[];
  caddy?: Record<string, unknown>;
}

export interface ModuleInfo {
  name: string;
  title: string;
  version: string;
  description: string | null;
  isPresent: boolean;
  /** модуль из библиотеки neurocad-dev (blog, catalog, htmltemplate, webapp) */
  isBuiltin?: boolean;
}

export interface MenuResponse {
  items: {
    key: string; title: string; path: string; icon?: string; inMenu?: boolean; hasSettings?: boolean;
    /** объявление индивидуального левого меню экземпляра модуля (MENU в module.py) */
    menu?: { key?: string; title?: string; path?: string; icon?: string; end?: boolean; admin?: boolean }[];
  }[];
  admin: { key: string; title: string; path: string; icon?: string }[];
  /** посадочные страницы для гостя (когда навигатор гостю выключен) */
  guest?: { key: string; title: string; path: string; icon?: string }[];
  /** главная посадочная для гостя (куда вести с «/»), напр. /blog/landing */
  guestHome?: string;
  /** куда уводить вошедшего с главной («/»), например /assistent */
  home?: string;
}

/** HTML-страница модуля «HTML-страница» (данные в nc_e<nav_id>_pages). */
export interface CatalogBranch {
  title: string;
  navId?: number;
  children?: CatalogBranch[];
}

/** Страница каталога в страничном режиме — карточка статьи. */
export interface CatalogEntry {
  navId: number;
  title: string;
  description: string;
  slug: string;
  /** дата публикации (ISO) — created_at карточки */
  date: string | null;
  views: number;
  /** адрес SVG-обложки (/blog/cover/<nav_id>.svg) */
  cover: string;
}

/** Пункт меню leftsidebar экрана каталога (настройка модуля). */
export interface CatalogSidebarMenuItem {
  /** «pages» — строка «Страницы каталога» (авто-дерево), остальные — свои пункты */
  key: string;
  title: string;
  /** slug страницы (/blog/<slug>) или путь с «/» */
  slug: string;
  enabled: boolean;
}

export interface HtmlPageData {
  module: string;
  navId: number;
  id: string;
  title: string;
  html: string;
  exists: boolean;
  updatedAt?: string | null;
}

export interface HtmlPageSummary {
  id: string;
  title: string;
  updatedAt?: string | null;
}

export interface TrashItem extends NavNode {
  restorable: boolean;
  parentName: string | null;
  deletedAt?: string | null;
}

export interface RoleRight {
  module: string;
  canRead: boolean;
  canWrite: boolean;
}

export interface RoleInfo {
  id: number;
  code: string;
  title: string;
  isSystem: boolean;
  rights: RoleRight[];
}

export interface AdminStats {
  users: number;
  active: number;
  verified: number;
  admins: number;
  new7d: number;
  social: number;
}

export interface CaptchaChallenge {
  id: string;
  kind: CaptchaKind;
  question: string | null;
  siteKey: string | null;
}

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string = "error",
    readonly details: unknown = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

const camel = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
function map<T>(value: unknown, key: (k: string) => string): T {
  if (Array.isArray(value)) return value.map((v) => map(v, key)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[key(k)] = map(v, key);
    return out as T;
  }
  return value as T;
}

export type Query = Record<string, string | number | boolean | null | undefined>;

async function request<T>(
  method: string,
  path: string,
  opts: { query?: Query; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  // Все API — под единым префиксом /api (страницы SPA живут без него).
  const apiPath = path.startsWith("/api/") || path === "/api" ? path : `/api${path}`;
  const url = new URL(apiPath, window.location.origin);
  if (opts.query) {
    for (const [k, v] of Object.entries(opts.query)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(snake(k), String(v));
    }
  }

  const init: RequestInit = {
    method,
    credentials: "same-origin",
    headers: { Accept: "application/json" },
    signal: opts.signal,
  };
  if (opts.body !== undefined) {
    init.headers = { ...init.headers, "Content-Type": "application/json" };
    init.body = JSON.stringify(map(opts.body, snake));
  }

  const response = await fetch(url.pathname + url.search, init);
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = map(JSON.parse(text), camel);
    } catch {
      payload = text;
    }
  }

  if (!response.ok) {
    const body = (payload ?? {}) as { detail?: unknown; code?: string; message?: string };
    const detail = body.detail;
    const fromDetail =
      detail && typeof detail === "object" && "message" in (detail as object)
        ? String((detail as { message: unknown }).message)
        : typeof detail === "string"
          ? detail
          : null;
    const message = body.message ?? fromDetail ?? `HTTP ${response.status}`;
    const code =
      body.code ??
      (detail && typeof detail === "object" && "code" in (detail as object)
        ? String((detail as { code: unknown }).code)
        : "error");
    if (response.status === 401 && !path.startsWith("/auth/")) onUnauthorized?.();
    throw new ApiError(message, response.status, code, detail);
  }
  return payload as T;
}

/**
 * Escape hatch for module screens: the project's endpoints, same origin,
 * same credentials and the same error shape as the built-in API.
 *
 *     const campaigns = await call<Campaign[]>("GET", `/subscribe/${navId}/campaigns`);
 */
export const call = <T>(method: string, path: string, opts: { query?: Query; body?: unknown } = {}) =>
  request<T>(method, path, opts);

const get = <T>(path: string, query?: Query) => request<T>("GET", path, { query });
const post = <T>(path: string, body?: unknown, query?: Query) => request<T>("POST", path, { body, query });
const patch = <T>(path: string, body?: unknown) => request<T>("PATCH", path, { body });
const put = <T>(path: string, body?: unknown, query?: Query) => request<T>("PUT", path, { body, query });
const del = <T>(path: string, query?: Query) => request<T>("DELETE", path, { query });

export interface Credentials {
  username?: string;
  email: string;
  password: string;
}

export const api = {
  config: () => get<PublicConfig>("/auth/config"),

  // ---- session --------------------------------------------------------
  me: () => get<User>("/auth/me"),
  login: (
    identifier: string,
    password: string,
    remember = true,
    captcha?: { captchaId?: string; captchaAnswer?: string; captchaToken?: string },
  ) =>
    post<User>("/auth/login", {
      identifier,
      password,
      remember,
      captcha_id: captcha?.captchaId,
      captcha_answer: captcha?.captchaAnswer,
      captcha_token: captcha?.captchaToken,
    }),
  logout: () => post<{ ok: boolean }>("/auth/logout"),

  // ---- registration ---------------------------------------------------
  register: (body: {
    email: string;
    username: string;
    password: string;
    displayName?: string;
    captchaId?: string;
    captchaAnswer?: string;
    captchaToken?: string;
  }) => post<{ ok: boolean; message: string; emailSent: boolean }>("/auth/register", body),
  resendVerification: (email: string) =>
    post<{ ok: boolean; message: string }>("/auth/resend-verification", { email }),
  verifyEmail: (token: string) => post<User>("/auth/verify-email", { token }),

  // ---- password reset -------------------------------------------------
  requestReset: (email: string, captcha?: { id: string; answer: string }) =>
    post<{ ok: boolean; message: string }>("/auth/password/forgot", { email, ...captcha }),
  resetPassword: (token: string, password: string) =>
    post<{ ok: boolean; message: string }>("/auth/password/reset", { token, password }),
  changePassword: (currentPassword: string, newPassword: string) =>
    post<{ ok: boolean }>("/auth/password/change", {
      currentPassword,
      newPassword,
    }),

  // ---- captcha --------------------------------------------------------
  captcha: () => get<CaptchaChallenge>("/auth/captcha"),

  // ---- custom auth methods (registered by project modules) --------------
  providerLogin: (name: string, payload: Record<string, unknown>, remember = true) =>
    post<User>("/auth/providers/" + encodeURIComponent(name) + "/login", { payload, remember }),

  // ---- profile --------------------------------------------------------
  profile: () => get<User>("/profile"),
  updateProfile: (body: {
    displayName?: string | null;
    phone?: string | null;
    bio?: string | null;
    locale?: string;
    timezone?: string;
    homePath?: string | null;
  }) => patch<User>("/profile", body),
  updateAccount: (body: { email?: string; username?: string }) =>
    patch<User>("/profile/account", body),
  unlinkIdentity: (provider: string) => del<void>(`/profile/identities/${provider}`),

  // ---- admin ----------------------------------------------------------
  adminStats: () => get<AdminStats>("/admin/stats"),
  adminUsers: (q: { search?: string; role?: Role | ""; status?: string; limit?: number; offset?: number }) =>
    get<Page<User>>("/admin/users", q as Query),
  adminCreateUser: (body: { email: string; username: string; password: string; role: Role }) =>
    post<User>("/admin/users", body),
  adminUpdateUser: (
    id: number,
    body: { role?: Role; isActive?: boolean; isVerified?: boolean },
  ) => patch<User>(`/admin/users/${id}`, body),
  adminDeleteUser: (id: number) => del<{ ok: boolean }>(`/admin/users/${id}`),
  adminResetPassword: (id: number) =>
    post<{ temporaryPassword: string }>(`/admin/users/${id}/reset-password`),
  adminSettings: () => get<SettingsPayload>("/admin/settings"),

  // ---- navigation ------------------------------------------------------
  navTree: (space: NavSpace) => get<NavTree>("/nav/tree", { space }),
  navNode: (id: number) => get<NavNode>(`/nav/${id}`),
  navCreate: (body: {
    name: string;
    module?: string | null;
    parentId?: number | null;
    cardType?: NavCardType;
    description?: string | null;
    icon?: string | null;
    config?: Record<string, unknown>;
  }) => post<NavNode>("/nav", body),
  navUpdate: (id: number, body: Partial<{
    name: string;
    description: string | null;
    icon: string | null;
    config: Record<string, unknown>;
    sortOrder: number;
    parentId: number | null;
    cardType: NavCardType;
    slug: string | null;
  }>) => patch<NavNode>(`/nav/${id}`, body),
  /** Folders for the "move to…" select; ``exclude`` drops a node with its subtree. */
  navFolders: (exclude?: number) => get<NavFolder[]>("/nav/folders", { exclude }),
  /** Put a card or folder into another folder (``null`` — the top level). */
  navMove: (id: number, parentId: number | null) =>
    put<NavNode>(`/nav/${id}/move`, { parentId }),
  /** Переставить карточку выше/ниже среди соседей (меняется местами с соседней). */
  navReorder: (id: number, direction: "up" | "down") =>
    post<NavNode>(`/nav/${id}/reorder`, { direction }),
  navDelete: (id: number) => del<{ ok: boolean }>(`/nav/${id}`),
  navRestore: (id: number) => post<NavNode>(`/nav/${id}/restore`),
  navTrash: (limit = 50) => get<{ items: TrashItem[] }>("/nav/trash", { limit }),
  // ---- домены веток (п.13) ---------------------------------------------
  navDomainSet: (id: number, domain: string) =>
    put<NavDomainInfo>(`/nav/${id}/domain`, { domain }),
  navDomainClear: (id: number) =>
    del<{ ok: boolean; caddy?: Record<string, unknown> }>(`/nav/${id}/domain`),
  navDomainCheck: (id: number) => post<NavDomainInfo>(`/nav/${id}/domain/check`),
  /** Бесплатный домен 3-го уровня для карточки webapp: <username>.<апекс>. */
  navDomainFree: (id: number) =>
    post<NavDomainInfo & { caddy?: Record<string, unknown> }>(`/nav/${id}/domain/free`),
  navDomainCaddy: (id: number) => post<Record<string, unknown>>(`/nav/${id}/domain/caddy`),
  navDomains: () => get<NavDomainInfo[]>("/nav/domains"),
  navDomainsStatus: () => get<Record<string, unknown>>("/nav/domains/status"),

  // ---- menu (модули, доступные пользователю) ---------------------------
  menu: () => get<MenuResponse>("/api/menu"),

  // ---- модуль «Блог» (страницы статей) ---------------------------------
  htmlPageList: (navId: number) =>
    get<{ pages: HtmlPageSummary[] }>("/blog/pages", { nav_id: navId }),
  htmlPageGet: (navId: number, pageId = "index") =>
    get<HtmlPageData>("/blog/page", { nav_id: navId, page_id: pageId }),
  htmlPagePut: (navId: number, body: { title?: string; html: string }, pageId = "index") =>
    put<HtmlPageData>("/blog/page", body, { nav_id: navId, page_id: pageId }),
  htmlPageToolCall: (body: { name: string; input: Record<string, unknown>; nav_id?: number | null }) =>
    post<{ result: Record<string, unknown> }>("/blog/tools/call", body),
  /** посадочные (blog со slug): список и одна по slug */
  landingList: () =>
    get<{
      items: { key: string; title: string; path: string; slug: string; navId: number; icon?: string }[];
      randomStart?: boolean;
      defaultSlug?: string | null;
    }>("/blog/landing"),
  landingOne: (slug: string) =>
    get<{ slug: string; navId: number; title: string; url: string; renderUrl: string; html?: string }>(
      `/blog/landing/${encodeURIComponent(slug)}`,
    ),
  /** HTML страницы для рендера в <div> (без iframe) */
  htmlPageDiv: (navId: number, pageId = "index") =>
    get<{ html: string; title: string }>(`/blog/div/${navId}`, { page_id: pageId }),
  /** +1 просмотр страницы (счётчик для карточек страничного режима) */
  blogView: (navId: number, pageId = "index") =>
    post<{ ok: boolean; views: number }>(`/blog/view?nav_id=${navId}&page_id=${encodeURIComponent(pageId)}`, {}),

  // ---- модуль «Шаблон HTML» ------------------------------------------
  htmlTemplateGet: (navId: number, templateId = "index") =>
    get<{ nav_id: number; template_id: string; title: string; html: string; css: string }>(
      "/htmltemplate/template",
      { nav_id: navId, template_id: templateId },
    ),
  htmlTemplateToolCall: (body: { name: string; input: Record<string, unknown>; nav_id?: number | null }) =>
    post<{ result: Record<string, unknown> }>("/htmltemplate/tools/call", body),

  // ---- модуль «Каталог страниц» ----------------------------------------
  catalogMenu: (navId: number) =>
    get<{
      navId: number;
      title: string;
      canWrite: boolean;
      tree: { items: CatalogBranch[]; defaultNavId?: number };
      defaultNavId?: number | null;
      /** настройка модуля catalog: случайная страница при каждом открытии каталога */
      randomStart?: boolean;
      /** меню leftsidebar экрана каталога (настройка модуля) */
      sidebar?: { items: CatalogSidebarMenuItem[] };
      /** описание экземпляра (под заголовком каталога) */
      description?: string;
      /** «Страничный режим» (config.paged): список статей карточками */
      paged?: boolean;
      /** страницы каталога для страничного режима (плоско, в порядке дерева) */
      entries?: CatalogEntry[];
    }>("/catalog/menu", { nav_id: navId }),
  /** в какой каталог входит страница блога (null — ни в какой) */
  catalogLookup: (pageNavId: number) =>
    get<{ catalogNavId: number | null }>("/catalog/lookup", { page_nav_id: pageNavId }),
  catalogSidebarMenu: (navId: number) =>
    get<{ items: CatalogSidebarMenuItem[] }>("/catalog/sidebar-menu", { nav_id: navId }),
  catalogInstanceSettings: (navId: number) =>
    get<{ navId: number; randomStart: boolean; paged: boolean }>("/catalog/instance-settings", { nav_id: navId }),
  catalogSaveInstanceSettings: (navId: number, values: { randomStart?: boolean; paged?: boolean }) =>
    put<{ navId: number; randomStart: boolean; paged: boolean }>("/catalog/instance-settings", values, { nav_id: navId }),
  catalogSaveSidebarMenu: (navId: number, items: CatalogSidebarMenuItem[]) =>
    put<{ items: CatalogSidebarMenuItem[] }>("/catalog/sidebar-menu", { items }, { nav_id: navId }),
  catalogTree: (navId: number) =>
    get<{
      navId: number;
      title: string;
      tree: { items: CatalogBranch[] };
      defaultNavId?: number | null;
      randomStart?: boolean;
    }>("/catalog/tree", { nav_id: navId }),
  catalogSetDefault: (navId: number, pageNavId: number | null) =>
    put<{ ok: boolean; defaultNavId: number | null }>("/catalog/default", { page_nav_id: pageNavId }, { nav_id: navId }),
  catalogSaveTree: (navId: number, items: CatalogBranch[], title?: string) =>
    put<{ ok: boolean }>("/catalog/tree", { items }, { nav_id: navId, title }),
  catalogToolCall: (navId: number, body: { name: string; input: Record<string, unknown> }) =>
    post<{ result: Record<string, unknown> }>("/catalog/tools/call", { ...body, nav_id: navId }),

  // ---- webapp: стартовая карточка экземпляра ----------------------------
  webappLanding: (navId: number) =>
    get<{
      navId: number;
      landingNavId: number | null;
      landingModule: string | null;
      cards: { id: number; name: string; module: string; depth: number }[];
      canEdit: boolean;
    }>("/webapp/landing", { nav_id: navId }),
  webappSetLanding: (navId: number, landingNavId: number | null) =>
    put<{ ok: boolean; landingNavId: number | null; landingModule: string | null }>("/webapp/landing", {
      navId,
      landingNavId,
    }),
  /** Войти в дочернее приложение как его суперадмин (только корневой суперадмин) */
  webappEnter: (navId: number) =>
    post<{ ok: boolean; navId: number; title: string; domain: string | null }>(`/webapp/${navId}/enter`, {}),
  /** Выйти из дочернего приложения — назад в сессию админа корня */
  webappExit: () => post<{ ok: boolean; exited: boolean }>("/webapp/exit", {}),

  // ---- module catalogue and roles (superadmin) -------------------------
  coreModules: () => get<ModuleInfo[]>("/core/modules"),
  /** точки расширения (slots): что модули вписывают в экраны других модулей */
  coreExtensions: (slot?: string, navId?: number) => {
    const qs: string[] = [];
    if (slot) qs.push(`slot=${encodeURIComponent(slot)}`);
    if (navId) qs.push(`nav_id=${navId}`);
    const q = qs.length ? `?${qs.join("&")}` : "";
    return get<{ slots: Array<{ key: string; title: string; owner: string; items: Array<Record<string, unknown>> }> }>(
      `/core/extensions${q}`,
    );
  },
  coreRoles: () => get<RoleInfo[]>("/core/roles"),
  coreCreateRole: (body: { code: string; title: string; description?: string | null }) =>
    post<RoleInfo>("/core/roles", body),
  coreUpdateRole: (id: number, body: { title?: string; description?: string | null }) =>
    patch<RoleInfo[]>(`/core/roles/${id}`, body),
  coreDeleteRole: (id: number) => del<RoleInfo[]>(`/core/roles/${id}`),
  coreSetRight: (roleId: number, body: { module: string; canRead: boolean; canWrite: boolean }) =>
    put<RoleInfo[]>(`/core/roles/${roleId}/rights`, body),
  coreRemoveRight: (roleId: number, module: string) =>
    del<RoleInfo[]>(`/core/roles/${roleId}/rights/${encodeURIComponent(module)}`),
  adminSaveSettings: (values: Record<string, unknown>) =>
    patch<SettingsPayload>("/admin/settings", { values }),
  adminResetSetting: (key: string) =>
    del<SettingsPayload>(`/admin/settings/${encodeURIComponent(key)}`),
  // Настройки модуля: единый API для любого модуля, объявившего SETTINGS
  moduleSettings: (module: string) => get<SettingsPayload>(`/api/${encodeURIComponent(module)}/settings`),
  moduleSaveSettings: (module: string, values: Record<string, unknown>) =>
    patch<SettingsPayload>(`/api/${encodeURIComponent(module)}/settings`, { values }),
  moduleResetSetting: (module: string, key: string) =>
    del<SettingsPayload>(`/api/${encodeURIComponent(module)}/settings/${encodeURIComponent(key)}`),
};
