// neurocad_dev/front/src/lib/settingsFields.tsx
//
// Общие элементы форм настроек: поле (SettingField) и черновик значений
// (initialDraft). Используются глобальной страницей настроек (SettingsPage)
// и настройками модуля (ModuleSettingsPage).

import type { SettingDefinition, SettingsPayload } from "@/lib/api";

export type Draft = Record<string, string | number | boolean | null>;

export function SettingField({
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

export function initialDraft(payload: SettingsPayload): Draft {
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
