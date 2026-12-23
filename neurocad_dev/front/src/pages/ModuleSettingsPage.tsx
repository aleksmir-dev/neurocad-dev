// neurocad_dev/front/src/pages/ModuleSettingsPage.tsx

// Настройки текущего модуля: любой модуль, объявивший SETTINGS в module.py,
// получает единый экран /api/<module>/settings — без правки оболочки.
// Открывается шестерёнкой внизу левого меню.
//
// Вкладки:
//   1. «Настройки» — поля из SETTINGS модуля (как раньше);
//   2. «Меню (leftsidebar)» — (для каталога) редактируемая таблица левого меню
//      экрана каталога: строка «Страницы каталога» с флажком Вкл/выкл и любые
//      свои пункты меню со slug.
// Кнопки «Отмена» / «Сохранить» — внизу под вкладками.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";

import { api } from "@/lib/api";
import type { CatalogSidebarMenuItem, NavNode, SettingDefinition, SettingsPayload } from "@/lib/api";
import { Alert, Button, Card, CardBody, CardHeader, Field, Loading, useToast } from "@/components/ui";
import { IconChevron, IconUp, IconX } from "@/components/icons";
import { errorText } from "@/lib/hooks";
import { SettingField, initialDraft, type Draft } from "@/lib/settingsFields";
import { moduleForPath } from "@/lib/modules";
import { flattenCatalog, type CatalogBranch } from "@/lib/catalog";

/** Все карточки нужного модуля (рекурсивно) из дерева навигатора. */
function cardsOf(items: NavNode[], module: string, kind: "card" | "folder" = "card"): NavNode[] {
  const out: NavNode[] = [];
  const walk = (list: NavNode[]) => {
    for (const n of list) {
      if (n.module === module && n.cardType === kind) out.push(n);
      if (n.children?.length) walk(n.children);
    }
  };
  walk(items);
  return out;
}

/** Название модуля, для которого открыта страница настроек. */
function moduleFromPath(pathname: string): string | null {
  const explicit = /^\/module\/([^/]+)\/settings\/?$/.exec(pathname);
  if (explicit) return decodeURIComponent(explicit[1]);
  return moduleForPath(pathname);
}

/** У какого модуля есть вкладка «Меню (leftsidebar)». */
const SIDEBAR_MENU_MODULES = new Set(["catalog"]);

type Tab = "settings" | "sidebar" | "pages";

export function ModuleSettingsPage() {
  const location = useLocation();
  const toast = useToast();
  const module = moduleFromPath(location.pathname);
  const hasSidebar = module !== null && SIDEBAR_MENU_MODULES.has(module);
  const [tab, setTab] = useState<Tab>("settings");

  // --- вкладка 1: настройки модуля (SETTINGS) ---
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // --- вкладка 2: меню leftsidebar экрана каталога ---
  const [menuItems, setMenuItems] = useState<CatalogSidebarMenuItem[] | null>(null);
  const [menuSaved, setMenuSaved] = useState<CatalogSidebarMenuItem[]>([]);
  const [menuError, setMenuError] = useState<string | null>(null);
  const menuDirty = useMemo(
    () => menuItems !== null && JSON.stringify(menuItems) !== JSON.stringify(menuSaved),
    [menuItems, menuSaved],
  );

  // --- вкладка 3: «Страницы каталога» (состав, порядок, страничный режим) ---
  const [catList, setCatList] = useState<NavNode[] | null>(null);
  const [catId, setCatId] = useState<number | null>(null);
  const [catPaged, setCatPaged] = useState(false);
  const [catPagedSaved, setCatPagedSaved] = useState(false);
  const [catItems, setCatItems] = useState<CatalogBranch[] | null>(null);
  const [catItemsSaved, setCatItemsSaved] = useState<CatalogBranch[]>([]);
  const [catDefault, setCatDefault] = useState<number | null>(null);
  const [catDefaultSaved, setCatDefaultSaved] = useState<number | null>(null);
  const [catAvail, setCatAvail] = useState<NavNode[]>([]);
  const [catToAdd, setCatToAdd] = useState("");
  const [catError, setCatError] = useState<string | null>(null);
  const catDirty =
    catItems !== null &&
    (JSON.stringify(catItems) !== JSON.stringify(catItemsSaved) ||
      catPaged !== catPagedSaved ||
      catDefault !== catDefaultSaved);

  useEffect(() => {
    if (!module) return;
    setData(null);
    setError(null);
    setTab("settings");
    api
      .moduleSettings(module)
      .then((payload) => {
        setData(payload);
        setDraft(initialDraft(payload));
        setDirty(new Set());
      })
      .catch((err) => setError(errorText(err)));
  }, [module]);

  const loadSidebarMenu = useCallback(() => {
    if (!module || !SIDEBAR_MENU_MODULES.has(module)) return;
    setMenuError(null);
    api
      .catalogSidebarMenu()
      .then((res) => {
        const items = res.items ?? [];
        setMenuItems(items);
        setMenuSaved(items);
      })
      .catch((err) => setMenuError(errorText(err)));
  }, [module]);

  useEffect(() => {
    loadSidebarMenu();
  }, [loadSidebarMenu]);

  // список экземпляров каталога + все карточки блога (для «добавить страницу»)
  useEffect(() => {
    if (!module || !SIDEBAR_MENU_MODULES.has(module)) return;
    let alive = true;
    api
      .navTree("personal")
      .then((tree) => {
        if (!alive) return;
        const cats = cardsOf(tree.items ?? [], "catalog");
        setCatList(cats);
        setCatAvail(cardsOf(tree.items ?? [], "blog"));
        setCatId((prev) => prev ?? (cats[0]?.id ?? null));
      })
      .catch((err) => {
        if (alive) setCatError(errorText(err));
      });
    return () => {
      alive = false;
    };
  }, [module]);

  // выбранный экземпляр каталога → дерево / paged / страница по умолчанию
  const loadCatalog = useCallback((id: number | null) => {
    if (id === null) return;
    let alive = true;
    setCatError(null);
    setCatItems(null);
    Promise.all([api.catalogTree(id), api.navNode(id)])
      .then(([res, node]) => {
        if (!alive) return;
        const flat = flattenCatalog(res.tree?.items ?? []).map((b) => ({ title: b.title, navId: b.navId }));
        setCatItems(flat);
        setCatItemsSaved(flat);
        const def = res.defaultNavId ?? null;
        setCatDefault(def);
        setCatDefaultSaved(def);
        const paged = Boolean((node.config as { paged?: boolean } | undefined)?.paged);
        setCatPaged(paged);
        setCatPagedSaved(paged);
      })
      .catch((err) => {
        if (alive) setCatError(errorText(err));
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (tab !== "pages" || catId === null) return;
    return loadCatalog(catId);
  }, [tab, catId, loadCatalog]);

  const catInTree = useMemo(
    () => new Set((catItems ?? []).map((b) => b.navId).filter(Boolean) as number[]),
    [catItems],
  );
  const catCandidates = useMemo(() => catAvail.filter((c) => !catInTree.has(c.id)), [catAvail, catInTree]);
  const catMove = useCallback((index: number, dir: -1 | 1) => {
    setCatItems((prev) => {
      if (!prev) return prev;
      const next = [...prev];
      const j = index + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });
  }, []);
  const catRemove = useCallback((index: number) => {
    setCatItems((prev) => (prev ? prev.filter((_, i) => i !== index) : prev));
  }, []);
  const catAdd = useCallback(() => {
    const id = Number(catToAdd);
    if (!id) return;
    const card = catAvail.find((c) => c.id === id);
    if (!card) return;
    setCatItems((prev) => [...(prev ?? []), { title: card.name, navId: card.id }]);
    setCatToAdd("");
  }, [catToAdd, catAvail]);

  const grouped = useMemo(() => {
    const map = new Map<string, SettingDefinition[]>();
    for (const def of data?.settingDefinitions ?? []) {
      map.set(def.group, [...(map.get(def.group) ?? []), def]);
    }
    return [...map.entries()];
  }, [data]);

  if (!module) {
    return (
      <div className="page">
        <Alert kind="warn">Настройки модуля открываются с экрана модуля — выберите модуль в меню.</Alert>
      </div>
    );
  }
  if (!data && !error) return <Loading label="Загрузка настроек…" />;
  if (!data) {
    return (
      <div className="page">
        <Alert kind="error">{error}</Alert>
      </div>
    );
  }

  function set(key: string, value: string | number | boolean | null) {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setDirty((prev) => new Set(prev).add(key));
  }

  function updateMenu(index: number, patch: Partial<CatalogSidebarMenuItem>) {
    setMenuItems((prev) => (prev ? prev.map((it, i) => (i === index ? { ...it, ...patch } : it)) : prev));
  }

  function addMenuItem() {
    setMenuItems((prev) => {
      const list = prev ?? [];
      const n = list.length + 1;
      return [...list, { key: `item-${Date.now().toString(36)}-${n}`, title: "", slug: "", enabled: true }];
    });
  }

  function removeMenuItem(index: number) {
    setMenuItems((prev) => (prev ? prev.filter((_, i) => i !== index) : prev));
  }

  const settingsDirty = dirty.size > 0;
  const anyDirty = settingsDirty || menuDirty || catDirty;

  async function save() {
    if (!module) return;
    setBusy(true);
    setError(null);
    setMenuError(null);
    try {
      if (settingsDirty) {
        const payload: Record<string, unknown> = {};
        for (const key of dirty) {
          const def = data!.settingDefinitions.find((d) => d.key === key);
          if (def?.secret && !draft[key]) continue; // пустое поле — не трогать сохранённый секрет
          payload[key] = draft[key];
        }
        const next = await api.moduleSaveSettings(module, payload);
        setData(next);
        setDraft(initialDraft(next));
        setDirty(new Set());
      }
      if (hasSidebar && menuDirty && menuItems) {
        const next = await api.catalogSaveSidebarMenu(menuItems);
        const items = next.items ?? [];
        setMenuItems(items);
        setMenuSaved(items);
      }
      if (hasSidebar && catDirty && catId !== null && catItems) {
        if (catPaged !== catPagedSaved) {
          const node = await api.navNode(catId);
          const cfg = { ...((node.config as Record<string, unknown> | undefined) ?? {}), paged: catPaged };
          await api.navUpdate(catId, { config: cfg });
          setCatPagedSaved(catPaged);
        }
        const items = catItems.filter((b) => b.navId);
        if (JSON.stringify(items) !== JSON.stringify(catItemsSaved.filter((b) => b.navId))) {
          await api.catalogSaveTree(catId, items);
          setCatItemsSaved(items);
          setCatItems(items);
        }
        const def = catDefault && items.some((b) => b.navId === catDefault) ? catDefault : null;
        if (def !== catDefaultSaved) {
          await api.catalogSetDefault(catId, def);
          setCatDefault(def);
          setCatDefaultSaved(def);
        }
      }
      toast("Настройки сохранены", "success");
    } catch (err) {
      if (menuDirty) setMenuError(errorText(err));
      else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    // откат несохранённых изменений текущей вкладки (и второй, если правили)
    setDraft(initialDraft(data!));
    setDirty(new Set());
    setMenuItems(menuSaved);
    setCatItems(catItemsSaved);
    setCatPaged(catPagedSaved);
    setCatDefault(catDefaultSaved);
    setError(null);
    setMenuError(null);
    setCatError(null);
  }

  async function reset(key: string) {
    if (!module) return;
    setBusy(true);
    try {
      const next = await api.moduleResetSetting(module, key);
      setData(next);
      setDraft(initialDraft(next));
      setDirty((prev) => {
        const copy = new Set(prev);
        copy.delete(key);
        return copy;
      });
      toast("Значение по умолчанию восстановлено", "success");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div className="muted">
          Настройки модуля. Секреты хранятся зашифрованными и обратно не показываются.
        </div>
      </header>

      <div className="tabs" role="tablist" aria-label="Разделы настроек" style={{ marginBottom: 14 }}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "settings"}
          className={`tab${tab === "settings" ? " active" : ""}`}
          onClick={() => setTab("settings")}
        >
          Настройки
        </button>
        {hasSidebar ? (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "sidebar"}
            className={`tab${tab === "sidebar" ? " active" : ""}`}
            onClick={() => setTab("sidebar")}
          >
            Меню (leftsidebar)
          </button>
        ) : null}
        {hasSidebar ? (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "pages"}
            className={`tab${tab === "pages" ? " active" : ""}`}
            onClick={() => setTab("pages")}
          >
            Страницы каталога
          </button>
        ) : null}
      </div>

      {tab === "settings" ? (
        <>
          {error ? (
            <div style={{ marginBottom: 14 }}>
              <Alert kind="error">{error}</Alert>
            </div>
          ) : null}
          <div className="settings-grid">
            {grouped.map(([group, defs]) => (
              <Card key={group} className="settings-card">
                <CardHeader title={data.groups[group] ?? group} />
                <CardBody className="stack-sm">
                  {defs.map((def) => (
                    <SettingField
                      key={def.key}
                      def={def}
                      value={draft[def.key] ?? null}
                      hasValue={data.settingValues[def.key]?.hasValue ?? false}
                      overridden={def.overridden}
                      isDefault={data.settingValues[def.key]?.isDefault ?? true}
                      dirty={dirty.has(def.key)}
                      onChange={(value) => set(def.key, value)}
                      onReset={() => reset(def.key)}
                      disabled={busy}
                    />
                  ))}
                </CardBody>
              </Card>
            ))}
          </div>
        </>
      ) : null}

      {tab === "sidebar" ? (
        <Card className="settings-card">
          <CardHeader title="Меню (leftsidebar) экрана каталога" />
          <CardBody className="stack-sm">
            {menuError ? <Alert kind="error">{menuError}</Alert> : null}
            {menuItems === null ? (
              <Loading label="Загрузка меню…" />
            ) : (
              <>
                <div className="table-wrap">
                  <table className="table nav-sidebar-table">
                    <thead>
                      <tr>
                        <th>Пункт меню</th>
                        <th>Slug</th>
                        <th style={{ width: 90 }}>Вкл/выкл</th>
                        <th style={{ width: 40 }} />
                      </tr>
                    </thead>
                    <tbody>
                      {menuItems.map((it, index) => (
                        <tr key={it.key}>
                          <td>
                            <input
                              className="input"
                              value={it.title}
                              placeholder="Название пункта"
                              onChange={(e) => updateMenu(index, { title: e.target.value })}
                            />
                          </td>
                          <td>
                            {it.key === "pages" ? (
                              <span className="muted">дерево страниц каталога</span>
                            ) : (
                              <input
                                className="input mono"
                                value={it.slug}
                                placeholder="например deepseek или /wallet"
                                onChange={(e) => updateMenu(index, { slug: e.target.value })}
                              />
                            )}
                          </td>
                          <td>
                            <label className="switch-row" title={it.enabled ? "Включён" : "Выключен"}>
                              <input
                                type="checkbox"
                                role="switch"
                                className="switch"
                                checked={it.enabled}
                                onChange={(e) => updateMenu(index, { enabled: e.target.checked })}
                                aria-label={`Пункт «${it.title || it.key}» включён`}
                              />
                            </label>
                          </td>
                          <td>
                            {it.key === "pages" ? null : (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-icon"
                                title="Удалить пункт"
                                aria-label="Удалить пункт"
                                onClick={() => removeMenuItem(index)}
                              >
                                <IconX size={15} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div>
                  <Button size="sm" variant="ghost" onClick={addMenuItem} disabled={busy}>
                    + Добавить пункт меню
                  </Button>
                </div>
                <div className="field-hint">
                  Slug — адрес страницы: <code>deepseek</code> → <code>/blog/p/deepseek</code>; путь с «/» (например{" "}
                  <code>/wallet</code>) открывается как есть.
                </div>
              </>
            )}
          </CardBody>
        </Card>
      ) : null}

      {tab === "pages" ? (
        <Card className="settings-card">
          <CardHeader title="Страницы каталога" />
          <CardBody className="stack-sm">
            {catError ? <Alert kind="error">{catError}</Alert> : null}
            {catList === null ? (
              <Loading label="Загрузка каталогов…" />
            ) : catList.length === 0 ? (
              <div className="muted">Экземпляров каталога нет — создайте карточку модуля «Каталог страниц» в Навигаторе.</div>
            ) : (
              <>
                <Field label="Экземпляр каталога" htmlFor="cat-instance">
                  <select
                    id="cat-instance"
                    className="input"
                    style={{ maxWidth: 420 }}
                    value={catId === null ? "" : String(catId)}
                    onChange={(e) => setCatId(e.target.value ? Number(e.target.value) : null)}
                  >
                    {catList.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name} (#{c.id})
                      </option>
                    ))}
                  </select>
                </Field>
                <label className="switch-row" style={{ marginTop: 10 }}>
                  <span className="switch-text">
                    <span>Страничный режим</span>
                    <span className="field-hint">каталог как блог: карточки статей с обложками, поиск и пагинация</span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    className="switch"
                    checked={catPaged}
                    onChange={(e) => setCatPaged(e.target.checked)}
                  />
                </label>
                <h4 style={{ margin: "14px 0 6px" }}>Страницы</h4>
                {catItems === null ? (
                  <Loading label="Загрузка страниц…" />
                ) : catItems.length === 0 ? (
                  <div className="muted">Страниц пока нет — добавьте ниже.</div>
                ) : (
                  <ol className="nav-props-pages">
                    {catItems.map((b, i) => (
                      <li key={`${b.navId ?? b.title}-${i}`}>
                        <span className="nav-props-page-title">{b.title}</span>
                        {b.navId ? <span className="faint">#{b.navId}</span> : null}
                        <span className="nav-props-page-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-icon"
                            title="Выше"
                            aria-label="Выше"
                            onClick={() => catMove(i, -1)}
                            disabled={i === 0}
                          >
                            <IconUp size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-icon"
                            title="Ниже"
                            aria-label="Ниже"
                            onClick={() => catMove(i, 1)}
                            disabled={i === catItems.length - 1}
                          >
                            <IconChevron size={14} className="nav-props-chevron-down" />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-icon"
                            title="Убрать из каталога"
                            aria-label="Убрать из каталога"
                            onClick={() => catRemove(i)}
                          >
                            <IconX size={14} />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
                <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <select
                    className="input"
                    style={{ height: 32, padding: "0 8px", fontSize: 13, width: 260 }}
                    value={catToAdd}
                    onChange={(e) => setCatToAdd(e.target.value)}
                    aria-label="Добавить страницу"
                  >
                    <option value="">— Добавить страницу… —</option>
                    {catCandidates.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <Button size="sm" variant="ghost" onClick={catAdd} disabled={!catToAdd}>
                    Добавить
                  </Button>
                </div>
                <Field label="Страница по умолчанию (открывается при входе в каталог)" htmlFor="cat-default">
                  <select
                    id="cat-default"
                    className="input"
                    style={{ height: 32, padding: "0 8px", fontSize: 13, maxWidth: 320 }}
                    value={catDefault ? String(catDefault) : ""}
                    onChange={(e) => setCatDefault(e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">Первая в списке</option>
                    {(catItems ?? [])
                      .filter((b) => b.navId)
                      .map((b) => (
                        <option key={b.navId} value={String(b.navId)}>
                          {b.title}
                        </option>
                      ))}
                  </select>
                </Field>
              </>
            )}
          </CardBody>
        </Card>
      ) : null}

      {/* Отмена / Сохранить — внизу под вкладками */}
      <div className="settings-actions">
        <Button variant="ghost" onClick={cancel} disabled={busy || !anyDirty}>
          Отмена
        </Button>
        <Button variant="primary" onClick={save} loading={busy} disabled={!anyDirty}>
          Сохранить
        </Button>
      </div>
    </div>
  );
}
