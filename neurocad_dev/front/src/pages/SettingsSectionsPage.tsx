// neurocad_dev/front/src/pages/SettingsSectionsPage.tsx
//
// Разделы настроек приложения (только суперадмин). Вместо одной простыни
// из 79 полей — у каждого раздела меню своя страница со своей группой(ами)
// настроек (/admin/settings отдаёт всё, страница фильтрует по группам):
//
//   Авторизация  → auth (+ sessions: сроки/лимиты входа живут при входе)
//   Почта        → smtp + app.base_url (адрес сайта для ссылок в письмах)
//   LLM          → llm
//   Legal        → legal
//   Домены       → caddy
//   Настройки    → app + sessions
//   Чат          → инфо-панель (ChatInfoPage)
//
// Соцвходы (social.*) уезжают в отдельный модуль «Вход через партнёров».

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { api } from "@/lib/api";
import type { SettingDefinition, SettingsPayload } from "@/lib/api";
import { SettingField, initialDraft, type Draft } from "@/lib/settingsFields";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Loading, useToast } from "@/components/ui";
import { errorText } from "@/lib/hooks";

export type SectionKey = "auth" | "mail" | "llm" | "legal" | "domains" | "settings" | "chat";

/** Какие группы (из SETTINGS_DEFS библиотеки) в каком разделе меню. */
export const SECTION_GROUPS: Record<SectionKey, string[]> = {
  auth: ["auth"],
  mail: ["smtp"],
  llm: ["llm"],
  legal: ["legal"],
  domains: ["caddy"],
  settings: ["app", "sessions"],
  chat: [],
};

/** Заголовки разделов (совпадают с пунктами меню). */
export const SECTION_TITLES: Record<SectionKey, string> = {
  auth: "Авторизация",
  mail: "Почта",
  llm: "LLM",
  legal: "Legal",
  domains: "Домены",
  settings: "Настройки",
  chat: "Чат",
};

/** Ключи настроек, которые относятся к разделу (по группе, плюс исключения). */
const EXTRA_KEYS: Partial<Record<SectionKey, string[]>> = {
  mail: ["app.base_url"],
};

function sectionOfKey(group: string): SectionKey | null {
  for (const [section, groups] of Object.entries(SECTION_GROUPS) as [SectionKey, string[]][]) {
    if (groups.includes(group)) return section;
  }
  return null;
}

/**
 * Общая страница раздела: формы группы(ами) настроек, кнопка «Сохранить (N)»
 * в шапке, сброс каждого поля к значению из .env.
 */
export function SectionSettingsPage({
  section,
  hint,
}: {
  section: SectionKey;
  hint?: string;
}) {
  const toast = useToast();
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .adminSettings()
      .then((payload) => {
        setData(payload);
        setDraft(initialDraft(payload));
        setDirty(new Set());
        setError(null);
      })
      .catch((err) => setError(errorText(err)));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const defs = useMemo(() => {
    if (!data) return [] as SettingDefinition[];
    const allowed = new Set(SECTION_GROUPS[section]);
    const extras = new Set(EXTRA_KEYS[section] ?? []);
    return data.settingDefinitions.filter((d) => allowed.has(d.group) || extras.has(d.key));
  }, [data, section]);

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
    setBusy(true);
    setError(null);
    const payload: Record<string, unknown> = {};
    for (const key of dirty) {
      const def = data!.settingDefinitions.find((d) => d.key === key);
      if (def?.secret && !draft[key]) continue; // пустое поле секрета = «оставить сохранённое»
      payload[key] = draft[key];
    }
    try {
      const next = await api.adminSaveSettings(payload);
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
    setBusy(true);
    try {
      const next = await api.adminResetSetting(key);
      setData(next);
      setDraft(initialDraft(next));
      setDirty((prev) => {
        const copy = new Set(prev);
        copy.delete(key);
        return copy;
      });
      toast("Значение из .env восстановлено", "success");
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
          {hint ?? "Сохранённые здесь значения важнее .env. Секреты хранятся зашифрованными и обратно не показываются."}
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

      {section === "auth" ? (
        <div style={{ marginBottom: 14 }}>
        <Card className="settings-card">
          <CardHeader title="Вход через партнёров" />
          <CardBody className="stack-sm">
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Яндекс, VK ID, Сбер ID, Mail.ru, MAX — отдельный модуль «Вход через партнёров».
              Включение и ключи провайдеров настраиваются там же.
            </p>
            <div>
              <Link className="btn btn-sm btn-primary" to="/module/partner_login/settings">
                Настроить провайдеров
              </Link>
            </div>
          </CardBody>
        </Card>
        </div>
      ) : null}

      {defs.length === 0 ? (
        <Alert kind="info">В этом разделе пока нет настроек.</Alert>
      ) : (
        <div className="settings-grid">
          {[...new Set(defs.map((d) => d.group))].map((group) => {
            const groupDefs = defs.filter((d) => d.group === group);
            return (
              <Card key={group} className="settings-card">
                <CardHeader
                  title={
                    <span className="card-title-row">
                      {data.groups[group] ?? group}
                      {groupDefs.some((d) => d.overridden) ? (
                        <span className="badge badge-accent">изменено</span>
                      ) : null}
                    </span>
                  }
                />
                <CardBody className="stack-sm">
                  {groupDefs.map((def) => (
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
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Сводка настроек (для отладки/карты разделов): не используется в меню. */
export function sectionsForGroup(group: string): SectionKey[] {
  const out: SectionKey[] = [];
  const s = sectionOfKey(group);
  if (s) out.push(s);
  for (const [section, keys] of Object.entries(EXTRA_KEYS) as [SectionKey, string[]][]) {
    if (keys.some((k) => k.startsWith(group + "."))) out.push(section);
  }
  return out;
}

export { Badge };
