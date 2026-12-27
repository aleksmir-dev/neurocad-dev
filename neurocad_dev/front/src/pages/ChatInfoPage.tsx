// neurocad_dev/front/src/pages/ChatInfoPage.tsx
//
// Раздел «Чат» в меню приложения — не настройки, а информационная панель:
// сводка о том, чем живёт чат-поддержка (LLM-провайдер, модель) и что
// подключено к базе знаний (источники, чанки). Ручной пересборки здесь нет:
// БЗ актуализируется сама при выпуске новой версии модуля/приложения.

import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import type { SettingsPayload } from "@/lib/api";
import { Alert, Badge, Card, CardBody, CardHeader, Loading } from "@/components/ui";
import { errorText } from "@/lib/hooks";

interface KnowledgeSourceStat {
  source: string;
  version: string;
  chunks: number;
  updated_at: string | null;
}

interface KnowledgeStats {
  provider: string;
  nav_id: number;
  sources: KnowledgeSourceStat[];
  chunks: number;
  chars: number;
  updated_at: string | null;
}

function onOff(value: unknown): boolean {
  return value === true || value === "true" || value === 1 || value === "1";
}

function sourceTitle(source: string): string {
  if (source === "app") return "Приложение";
  if (source === "blog") return "Статьи (блог)";
  if (source.startsWith("module:")) return `Модуль «${source.slice(7)}»`;
  return source;
}

export function ChatInfoPage() {
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [kb, setKb] = useState<KnowledgeStats | null>(null);
  const [kbError, setKbError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .adminSettings()
      .then((payload) => {
        setData(payload);
        setError(null);
      })
      .catch((err) => setError(errorText(err)));
    fetch("/api/chat/knowledge", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((payload: KnowledgeStats) => setKb(payload))
      .catch((err) => setKbError(errorText(err)));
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
            {kbError ? <Alert kind="warn">{kbError}</Alert> : null}
            {!kb && !kbError ? <Loading label="Загрузка…" /> : null}
            {kb ? (
              <>
                <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <Badge kind="ok">{kb.chunks} чанков</Badge>
                  <Badge kind="accent">{kb.sources.length} источников</Badge>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {Math.round(kb.chars / 1000)} тыс. знаков · индекс {kb.provider}
                  </span>
                </div>
                {kb.updated_at ? (
                  <div className="muted" style={{ fontSize: 12 }}>
                    Последняя сборка: {new Date(kb.updated_at).toLocaleString("ru-RU")}
                  </div>
                ) : null}
                <div className="kb-sources" style={{ maxHeight: 260, overflowY: "auto", fontSize: 12.5 }}>
                  {kb.sources.map((s) => (
                    <div
                      key={s.source}
                      className="row"
                      style={{ gap: 8, justifyContent: "space-between", padding: "3px 0" }}
                    >
                      <span>{sourceTitle(s.source)}</span>
                      <span className="muted">
                        {s.chunks} · v{s.version.split(":")[0] || "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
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
