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
import type { CatalogSidebarMenuItem, SettingDefinition, SettingsPayload } from "@/lib/api";
import { Alert, Button, Card, CardBody, CardHeader, Loading, useToast } from "@/components/ui";
import { IconX } from "@/components/icons";
import { errorText } from "@/lib/hooks";
import { SettingField, initialDraft, type Draft } from "@/lib/settingsFields";
import { moduleForPath } from "@/lib/modules";

/** Название модуля, для которого открыта страница настроек. */
function moduleFromPath(pathname: string): string | null {
  const explicit = /^\/module\/([^/]+)\/settings\/?$/.exec(pathname);
  if (explicit) return decodeURIComponent(explicit[1]);
  return moduleForPath(pathname);
}

/** У какого модуля есть вкладка «Меню (leftsidebar)». */
const SIDEBAR_MENU_MODULES = new Set(["catalog"]);

type Tab = "settings" | "sidebar";

export function ModuleSettingsPage() {
  const location = useLocation();
  const toast = useToast();
  const module = moduleFromPath(location.pathname);
  // экземпляр модуля: ?nav_id=<id> (ссылка «Настройки» из экрана /core/<module>/<id>)
  const navIdRaw = Number(new URLSearchParams(location.search).get("nav_id"));
  const navId = Number.isFinite(navIdRaw) && navIdRaw > 0 ? navIdRaw : null;
  const hasSidebar = module !== null && SIDEBAR_MENU_MODULES.has(module) && navId !== null;
  // каталог с nav_id: настройки — экземпляра (random_start в config карточки)
  const isCatalogInstance = module === "catalog" && navId !== null;
  const [tab, setTab] = useState<Tab>("settings");
  const [instRandom, setInstRandom] = useState(false);
  const [instRandomSaved, setInstRandomSaved] = useState(false);
  const [instPaged, setInstPaged] = useState(false);
  const [instPagedSaved, setInstPagedSaved] = useState(false);
  const [instError, setInstError] = useState<string | null>(null);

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

  useEffect(() => {
    if (!module) return;
    setData(null);
    setError(null);
    setTab("settings");
    if (module === "catalog" && navId !== null) {
      // настройки экземпляра каталога (config карточки)
      setInstError(null);
      api
        .catalogInstanceSettings(navId)
        .then((res) => {
          setInstRandom(Boolean(res.randomStart));
          setInstRandomSaved(Boolean(res.randomStart));
          setInstPaged(Boolean(res.paged));
          setInstPagedSaved(Boolean(res.paged));
        })
        .catch((err) => setInstError(errorText(err)));
      return;
    }
    api
      .moduleSettings(module)
      .then((payload) => {
        setData(payload);
        setDraft(initialDraft(payload));
        setDirty(new Set());
      })
      .catch((err) => setError(errorText(err)));
  }, [module, navId]);

  const loadSidebarMenu = useCallback(() => {
    if (!module || !SIDEBAR_MENU_MODULES.has(module) || navId === null) return;
    setMenuError(null);
    api
      .catalogSidebarMenu(navId)
      .then((res) => {
        const items = res.items ?? [];
        setMenuItems(items);
        setMenuSaved(items);
      })
      .catch((err) => setMenuError(errorText(err)));
  }, [module, navId]);

  useEffect(() => {
    loadSidebarMenu();
  }, [loadSidebarMenu]);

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
  // каталый экземпляр не грузит SETTINGS модуля (data === null — норма)
  if (!isCatalogInstance) {
    if (!data && !error) return <Loading label="Загрузка настроек…" />;
    if (!data) {
      return (
        <div className="page">
          <Alert kind="error">{error}</Alert>
        </div>
      );
    }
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
  const instDirty =
    isCatalogInstance && (instRandom !== instRandomSaved || instPaged !== instPagedSaved);
  const anyDirty = settingsDirty || menuDirty || instDirty;

  async function save() {
    if (!module) return;
    setBusy(true);
    setError(null);
    setMenuError(null);
    setInstError(null);
    try {
      if (isCatalogInstance && navId !== null) {
        const patch: { randomStart?: boolean; paged?: boolean } = {};
        if (instRandom !== instRandomSaved) patch.randomStart = instRandom;
        if (instPaged !== instPagedSaved) patch.paged = instPaged;
        if (Object.keys(patch).length > 0) {
          await api.catalogSaveInstanceSettings(navId, patch);
          setInstRandomSaved(instRandom);
          setInstPagedSaved(instPaged);
        }
      }
      if (!isCatalogInstance && settingsDirty) {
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
      if (hasSidebar && navId !== null && menuDirty && menuItems) {
        const next = await api.catalogSaveSidebarMenu(navId, menuItems);
        const items = next.items ?? [];
        setMenuItems(items);
        setMenuSaved(items);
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
    if (data) setDraft(initialDraft(data));
    setDirty(new Set());
    setMenuItems(menuSaved);
    setInstRandom(instRandomSaved);
    setInstPaged(instPagedSaved);
    setError(null);
    setMenuError(null);
    setInstError(null);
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
      </div>

      {tab === "settings" && isCatalogInstance ? (
        <Card className="settings-card">
          <CardHeader title="Настройки экземпляра каталога" />
          <CardBody className="stack-sm">
            {instError ? <Alert kind="error">{instError}</Alert> : null}
            <label className="check-row">
              <input
                type="checkbox"
                checked={instRandom}
                onChange={(e) => setInstRandom(e.target.checked)}
                disabled={busy}
              />
              <span>Случайная страница при каждом открытии каталога</span>
            </label>
            <div className="muted">
              вкл — при открытии каталога каждый раз открывается случайная страница из его папки;
              выкл — первая страница.
            </div>
            <label className="check-row" style={{ marginTop: 10 }}>
              <input
                type="checkbox"
                checked={instPaged}
                onChange={(e) => setInstPaged(e.target.checked)}
                disabled={busy}
              />
              <span>Страничный режим</span>
            </label>
            <div className="muted">
              каталог как блог: карточки статей с обложками, поиск и пагинация
            </div>
          </CardBody>
        </Card>
      ) : null}

      {tab === "settings" && !isCatalogInstance && data ? (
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
                  Slug — адрес страницы: <code>deepseek</code> → <code>/blog/deepseek</code>; путь с «/» (например{" "}
                  <code>/wallet</code>) открывается как есть.
                </div>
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
