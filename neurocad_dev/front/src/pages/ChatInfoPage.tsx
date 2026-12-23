// neurocad_dev/front/src/pages/ChatInfoPage.tsx
//
// Раздел «Чат» в меню приложения — не настройки, а информационная панель:
// сводка о том, чем живёт чат-поддержка (LLM-провайдер, модель) и что
// подключено к базе знаний (источники, чанки). Ручной пересборки здесь нет:
// БЗ актуализируется сама при выпуске новой версии модуля/приложения.
//
// Пока БЗ (сборщик) не реализована — панель показывает то, что знает:
// настроен ли LLM (ключ/модель/адрес) из /admin/settings.

import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import type { SettingsPayload } from "@/lib/api";
import { Alert, Badge, Card, CardBody, CardHeader, Loading } from "@/components/ui";
import { errorText } from "@/lib/hooks";

function onOff(value: unknown): boolean {
  return value === true || value === "true" || value === 1 || value === "1";
}

export function ChatInfoPage() {
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .adminSettings()
      .then((payload) => {
        setData(payload);
        setError(null);
      })
      .catch((err) => setError(errorText(err)));
  }, []);

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!data) return <Loading label="Загрузка…" />;

  const value = (key: string) => data.settingValues[key]?.value;
  const hasKey = Boolean(data.settingValues["llm.api_key"]?.hasValue);
  const keyOverridden = Boolean(data.settingDefinitions.find((d) => d.key === "llm.api_key")?.overridden);
  const model = String(value("llm.model") ?? "deepseek-chat");
  const baseUrl = String(value("llm.base_url") ?? "https://api.deepseek.com");
  const prompt = String(value("llm.system_prompt") ?? "");
  const guestNav = onOff(value("app.guest_nav"));

  return (
    <div className="page">
      <header className="page-head">
        <div className="muted">
          Чат в приложении — <b>техподдержка для всех пользователей</b>: отвечает на вопросы о приложении
          и подключённых модулях по базе знаний. Ниже — сводка: чем он пользуется и что в базе знаний.
        </div>
      </header>

      <div className="settings-grid">
        <Card className="settings-card">
          <CardHeader title="LLM-провайдер" />
          <CardBody className="stack-sm">
            <div className="row" style={{ gap: 8, alignItems: "center" }}>
              <span>Ключ модели</span>
              {hasKey ? <Badge kind="ok">настроен</Badge> : <Badge kind="warn">не настроен</Badge>}
              {keyOverridden ? <Badge kind="accent">из настроек</Badge> : null}
            </div>
            <div className="muted" style={{ fontSize: 13 }}>
              Модель: <code>{model}</code>
            </div>
            <div className="muted" style={{ fontSize: 13 }}>
              Адрес API: <code>{baseUrl}</code>
            </div>
            {!hasKey ? (
              <Alert kind="warn">
                LLM не настроен — чат-поддержка не отвечает. Задайте ключ в разделе «LLM».
              </Alert>
            ) : null}
          </CardBody>
        </Card>

        <Card className="settings-card">
          <CardHeader title="База знаний" />
          <CardBody className="stack-sm">
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Чат отвечает по базе знаний: модули и само приложение рассказывают о себе (описание, экраны,
              настройки, <code>knowledge.md</code>), а база хранит это чанками в локальном полнотекстовом
              индексе (FTS5). Актуализируется при выпуске новой версии модуля/приложения — вручную
              пересобирать ничего не нужно.
            </p>
            <Alert kind="info">
              Сборщик базы знаний и подключение источников — следующий шаг. Пока чат работает по
              общей системной подсказке.
            </Alert>
            {prompt ? (
              <div className="muted" style={{ fontSize: 12 }}>
                Системная подсказка задана (длина {prompt.length} знаков).
              </div>
            ) : null}
          </CardBody>
        </Card>

        <Card className="settings-card">
          <CardHeader title="Доступ" />
          <CardBody className="stack-sm">
            <div className="row" style={{ gap: 8, alignItems: "center" }}>
              <span>Навигатор для гостя</span>
              {guestNav ? <Badge kind="ok">включён</Badge> : <Badge kind="warn">выключен</Badge>}
            </div>
            <div className="muted" style={{ fontSize: 13 }}>
              Чат-поддержка доступна всем вошедшим (и гостю, если у него включён чат в настройках модуля
              «Ассистент»).
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
