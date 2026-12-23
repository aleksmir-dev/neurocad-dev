// neurocad_dev/front/src/pages/SettingsPage.tsx
//
// «Настройки» приложения (суперадмин) — самое общее: имя/поведение приложения
// (app.*) и сессии (sessions: сроки, «запомнить», cookie, лимиты входа),
// плюс стартовая карточка экземпляра webapp. Остальные группы настроек —
// в своих разделах меню (Авторизация, Почта, LLM, Legal, Домены).
//
// «Настройки» обычного пользователя — только тема интерфейса (светлая/тёмная/
// системная): UserSettingsPage.

import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

import { api } from "@/lib/api";
import { Alert, Button, Card, CardBody, CardHeader, Loading, useToast } from "@/components/ui";
import { errorText } from "@/lib/hooks";
import { SectionSettingsPage } from "./SettingsSectionsPage";
import {
  applyTheme,
  readThemePreference,
  saveThemePreference,
  subscribeSystemTheme,
  type ThemePreference,
} from "@/lib/theme";

/** Стартовая карточка экземпляра webapp (что открывается на "/" его домена). */
function WebappLandingCard({ navId }: { navId: number }) {
  const toast = useToast();
  const [data, setData] = useState<{
    landingNavId: number | null;
    cards: { id: number; name: string; module: string; depth: number }[];
    canEdit: boolean;
  } | null>(null);
  const [value, setValue] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .webappLanding(navId)
      .then((d) => {
        setData(d);
        setValue(d.landingNavId ? String(d.landingNavId) : "");
      })
      .catch((err) => setError(errorText(err)));
  }, [navId]);

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!data) return <Loading label="Загрузка…" />;
  if (!data.canEdit) return null;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.webappSetLanding(navId, value ? Number(value) : null);
      setValue(res.landingNavId ? String(res.landingNavId) : "");
      toast("Стартовая карточка сохранена", "success");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="settings-card">
      <CardHeader title="Стартовая карточка" />
      <CardBody className="stack-sm">
        <p className="settings-hint" style={{ margin: 0 }}>
          Что открывать на «/» домена этого приложения (гостю и пользователям). Например, «Каталог страниц»
          — тогда сразу откроется он. Пусто — Навигатор. Если у гостя нет доступа к карточке, он увидит
          «Нет доступа к этому разделу».
        </p>
        <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
          <select
            className="input"
            style={{ minWidth: 280 }}
            value={value}
            disabled={busy}
            onChange={(e) => setValue(e.target.value)}
          >
            <option value="">— Навигатор (по умолчанию) —</option>
            {data.cards.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {"· ".repeat(c.depth)}
                {c.name} ({c.module})
              </option>
            ))}
          </select>
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void save()}>
            Сохранить
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

/** «Настройки» приложения (суперадмин): app + sessions + стартовая карточка. */
export function AdminSettingsPage() {
  const location = useLocation();
  const webappMatch = /^\/core\/webapp\/(\d+)\/settings/.exec(location.pathname);
  const webappNavId = webappMatch ? Number(webappMatch[1]) : null;

  return (
    <div className="stack">
      {webappNavId !== null ? <WebappLandingCard navId={webappNavId} /> : null}
      <SectionSettingsPage section="settings" />
    </div>
  );
}

/** «Настройки» обычного пользователя: тема (светлая / тёмная / системная). */
export function UserSettingsPage() {
  const [pref, setPref] = useState<ThemePreference>(() => readThemePreference());

  useEffect(() => {
    applyTheme(pref);
    if (pref !== "system") return;
    return subscribeSystemTheme(() => applyTheme("system"));
  }, [pref]);

  function choose(value: ThemePreference) {
    setPref(value);
    saveThemePreference(value);
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">Настройки</h1>
      </header>
      <Card className="settings-card">
        <CardHeader title="Тема" />
        <CardBody className="stack-sm">
          <div className="row wrap" style={{ gap: 8 }}>
            {(
              [
                ["light", "Светлая"],
                ["dark", "Тёмная"],
                ["system", "Системная"],
              ] as [ThemePreference, string][]
            ).map(([value, label]) => (
              <Button
                key={value}
                size="sm"
                variant={pref === value ? "primary" : "ghost"}
                onClick={() => choose(value)}
              >
                {label}
              </Button>
            ))}
          </div>
          <p className="settings-hint" style={{ margin: 0 }}>
            «Системная» — следует настройке темы вашей ОС.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
