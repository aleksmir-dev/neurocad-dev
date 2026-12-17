// neurocad_dev/front/src/pages/ModuleSettingsPage.tsx

// Настройки текущего модуля: любой модуль, объявивший SETTINGS в module.py,
// получает единый экран /api/<module>/settings — без правки оболочки.
// Открывается шестерёнкой внизу левого меню.
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";

import { api } from "@/lib/api";
import type { SettingDefinition, SettingsPayload } from "@/lib/api";
import { Alert, Button, Card, CardBody, CardHeader, Loading, useToast } from "@/components/ui";
import { errorText } from "@/lib/hooks";
import { SettingField, initialDraft, type Draft } from "@/lib/settingsFields";
import { moduleForPath } from "@/lib/modules";

/** Название модуля, для которого открыта страница настроек. */
function moduleFromPath(pathname: string): string | null {
  const explicit = /^\/module\/([^/]+)\/settings\/?$/.exec(pathname);
  if (explicit) return decodeURIComponent(explicit[1]);
  return moduleForPath(pathname);
}

export function ModuleSettingsPage() {
  const location = useLocation();
  const toast = useToast();
  const module = moduleFromPath(location.pathname);
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!module) return;
    setData(null);
    setError(null);
    api
      .moduleSettings(module)
      .then((payload) => {
        setData(payload);
        setDraft(initialDraft(payload));
        setDirty(new Set());
      })
      .catch((err) => setError(errorText(err)));
  }, [module]);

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

  async function save() {
    if (!module) return;
    setBusy(true);
    setError(null);
    const payload: Record<string, unknown> = {};
    for (const key of dirty) {
      const def = data!.settingDefinitions.find((d) => d.key === key);
      if (def?.secret && !draft[key]) continue; // пустое поле — не трогать сохранённый секрет
      payload[key] = draft[key];
    }
    try {
      const next = await api.moduleSaveSettings(module, payload);
      setData(next);
      setDraft(initialDraft(next));
      setDirty(new Set());
      toast("Настройки сохранены", "success");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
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
        <div className="row">
          <Button variant="primary" onClick={save} loading={busy} disabled={dirty.size === 0}>
            Сохранить{dirty.size ? ` (${dirty.size})` : ""}
          </Button>
        </div>
      </header>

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
    </div>
  );
}
