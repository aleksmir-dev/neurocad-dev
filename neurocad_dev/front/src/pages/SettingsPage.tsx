// neurocad_dev/front/src/pages/SettingsPage.tsx

// Values saved here beat .env; secrets are write-only (server shows has_value).
import { useEffect, useMemo, useState } from "react";

import { api } from "@/lib/api";
import type { SettingDefinition, SettingsPayload } from "@/lib/api";
import { Alert, Button, Card, CardBody, CardHeader, Loading, useToast } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { errorText } from "@/lib/hooks";

type Draft = Record<string, string | number | boolean | null>;

const GROUP_ORDER = ["auth", "sessions", "smtp", "llm", "social.yandex", "social.vk", "social.sber", "social.mail", "social.max"];

const PROVIDER_HINT: Record<string, string> = {
  "social.yandex":
    "oauth.yandex.ru → создайте приложение «Для авторизации пользователей». Callback URL: <адрес сайта>/auth/social/yandex/callback (адрес сайта задаётся в «Почте» — BASE_URL).",
  "social.vk": "id.vk.ru → приложение типа «Веб». Redirect URL: <адрес сайта>/auth/social/vk/callback",
  "social.sber":
    "Сбер ID: зарегистрируйте приложение, получите Client ID/Secret. Redirect: <адрес сайта>/auth/social/sber/callback",
  "social.mail": "o2.mail.ru → приложение OAuth. Redirect: <адрес сайта>/auth/social/mail/callback",
  "social.max":
    "MAX: укажите токен бота и @username. Вход работает в мини-приложении MAX (initData проверяется на сервере).",
};

export function AdminSettingsPage() {
  const toast = useToast();
  const { reloadConfig } = useAuth();
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .adminSettings()
      .then((payload) => {
        setData(payload);
        setDraft(initialDraft(payload));
      })
      .catch((err) => setError(errorText(err)));
  }, []);

  const grouped = useMemo(() => {
    const map = new Map<string, SettingDefinition[]>();
    for (const def of data?.settingDefinitions ?? []) {
      map.set(def.group, [...(map.get(def.group) ?? []), def]);
    }
    return [...map.entries()].sort(
      (a, b) => (GROUP_ORDER.indexOf(a[0]) + 1 || 99) - (GROUP_ORDER.indexOf(b[0]) + 1 || 99),
    );
  }, [data]);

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
      // Empty secret input means "keep the stored one" — do not send it.
      if (def?.secret && !draft[key]) continue;
      payload[key] = draft[key];
    }
    try {
      const next = await api.adminSaveSettings(payload);
      setData(next);
      setDraft(initialDraft(next));
      setDirty(new Set());
      await reloadConfig(); // switches must reflect what is now in effect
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
      await reloadConfig();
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
        <div>
          <h1 className="page-title">Настройки</h1>
          <p className="muted page-sub">
            Сохранённые здесь значения важнее <code>.env</code>. Секреты хранятся зашифрованными и
            обратно не показываются.
          </p>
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
            <CardHeader
              title={
                <span className="card-title-row">
                  {data.groups[group] ?? group}
                  {defs.some((d) => d.overridden) ? <span className="badge badge-accent">изменено</span> : null}
                </span>
              }
            />
            {PROVIDER_HINT[group] ? (
              <p className="settings-hint">{PROVIDER_HINT[group]}</p>
            ) : null}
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

function SettingField({
  def,
  value,
  hasValue,
  overridden,
  isDefault,
  dirty,
  disabled,
  onChange,
  onReset,
}: {
  def: SettingDefinition;
  value: string | number | boolean | null;
  hasValue: boolean;
  overridden: boolean;
  isDefault: boolean;
  dirty: boolean;
  disabled: boolean;
  onChange: (value: string | number | boolean | null) => void;
  onReset: () => void;
}) {
  if (def.type === "bool") {
    return (
      <label className="switch-row">
        <span className="switch-text">
          <span>{def.label}</span>
          {dirty ? <span className="dirty-dot" title="не сохранено" /> : null}
        </span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          checked={Boolean(value)}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
      </label>
    );
  }

  if (def.type === "choice") {
    return (
      <label className="field">
        <span className="label">{def.label}</span>
        <select
          className="select"
          value={String(value ?? "")}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        >
          {def.choices.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
        {dirty ? <span className="field-hint dirty">не сохранено · <button type="button" className="link-btn" onClick={onReset}>сбросить</button></span> : null}
      </label>
    );
  }

  const isSecret = def.secret;
  const placeholder = isSecret
    ? hasValue && !dirty
      ? "•••••••• сохранено — введите, чтобы заменить"
      : ""
    : "";
  const shown = value === null || value === undefined ? "" : String(value);

  return (
    <div className="field">
      <div className="field-head">
        <label className="label" htmlFor={def.key}>
          {def.label}
          {isDefault && !dirty ? <span className="default-tag">по умолчанию</span> : null}
        </label>
        {dirty ? (
          <button type="button" className="link-btn" onClick={onReset} disabled={disabled}>
            сбросить
          </button>
        ) : null}
      </div>
      {def.type === "text" ? (
        <textarea
          id={def.key}
          className="input mono"
          rows={6}
          value={shown}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          id={def.key}
          className="input mono"
          type={isSecret ? (isSecret && value ? "text" : "password") : def.type === "int" ? "number" : "text"}
          value={shown}
          placeholder={placeholder}
          autoComplete="off"
          disabled={disabled}
          onChange={(e) =>
            // Number("") is 0 — an emptied number field must stay empty, not become 0.
            onChange(def.type === "int" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value)
          }
        />
      )}
      {def.hint ? <span className="field-hint">{def.hint}</span> : null}
      {overridden && !dirty ? <span className="field-hint origin">задано в админке · важнее .env</span> : null}
    </div>
  );
}

function initialDraft(payload: SettingsPayload): Draft {
  const draft: Draft = {};
  for (const [key, value] of Object.entries(payload.settingValues)) {
    const def = payload.settingDefinitions.find((d) => d.key === key);
    if (!def) continue;
    if (def.secret) {
      draft[key] = "";
      continue;
    }
    // Steer clear of null: it would flip a switch or blank a number.
    const effective = value.isDefault ? def.default : value.value;
    draft[key] = effective ?? (def.type === "bool" ? false : "");
  }
  return draft;
}
