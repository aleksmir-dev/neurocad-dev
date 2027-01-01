// neurocad_dev/front/src/chat/ChatDockWidget.tsx
//
// Виджет чата для правой панели (ChatDock): тот же порт assistent-ai.ru,
// который живёт в «Ассистенте». Панель показывает ОДИН чат на всех экранах.
//
// Когда виджет регистрируется (registerChatWidget), Layout рисует его справа;
// на узком экране панель открывается кнопкой.
//
// Ключ модели — на сервере: прокси /chat/anthropic/... подставляет ключ из
// «Настройки → ИИ»; в браузер ключ не попадает.

import { useEffect, useRef, useState } from "react";

import { App as PortedChat } from "../chat/aai/app/App";
// Переменные темы портированного чата (--dsw-*, --ds-*): без них background у
// sticky-поля ввода невалиден (transparent) и текст сообщений просвечивает
// сквозь него («каша» внизу чата).
import "../chat/aai/app/theme.css";
import { activeModuleAgent, subscribeModuleAgent } from "../lib/moduleAgent";
import { useAuth } from "../lib/auth";
import { selectSession, useChatStore } from "../chat/aai/services/chat/store.js";
import { useSettings } from "../chat/aai/services/settings.js";

type ChatConfig = {
  llm: { configured: boolean; model: string; base_url: string };
  system_prompt: string;
  user?: { id: number; username: string; role: string };
};

export function ChatDockWidget() {
  const { user } = useAuth();
  const [config, setConfig] = useState<ChatConfig | null>(null);
  const [error, setError] = useState("");
  const setSiderCollapsed = useSettings((s) => s.siderCollapsed);
  // Агент открытого модуля (если модуль его зарегистрировал): его чат идёт через свой API
  // модуля (direct), системный ключ модели для него не нужен.
  const [agent, setAgent] = useState<ReturnType<typeof activeModuleAgent>>(() => activeModuleAgent());
  useEffect(() => {
    const sync = () => setAgent(activeModuleAgent());
    sync();
    return subscribeModuleAgent(sync);
  }, []);

  // Панель справа — только чат: боковая панель портированного чата
  // (новые чаты, «Тариф», «Настройки») здесь лишняя.
  useEffect(() => {
    if (!setSiderCollapsed) useSettings.setState({ siderCollapsed: true });
  }, [setSiderCollapsed]);

  // Боковой панели со списком диалогов здесь нет, поэтому после перезагрузки
  // один раз открываем последний сохранённый чат (как выбрал бы из списка).
  // Дальше выбором управляет пользователь (переключатель чатов в шапке дока):
  // «Новый чат» выставляет activeId = null — повторно не навязываем последний.
  const ready = useChatStore((s) => s.ready);
  const activeId = useChatStore((s) => s.activeId);
  const sessions = useChatStore((s) => s.sessions);
  const freshChat = useChatStore((s) => s.freshChat);
  const autoSelected = useRef(false);
  useEffect(() => {
    if (!ready || autoSelected.current) return;
    autoSelected.current = true;
    // «Новый чат» нажат до монтирования виджета (док был закрыт) — не навязываем
    // последний сохранённый чат
    if (freshChat) {
      useChatStore.setState({ freshChat: false });
      return;
    }
    if (activeId === null && sessions.length > 0) {
      const last = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)[0];
      selectSession(last.id);
    }
  }, [ready, activeId, sessions]);

  useEffect(() => {
    let alive = true;
    fetch("/api/chat/config", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: ChatConfig) => {
        if (!alive) return;
        // подсказка роли: портированный чат читает её из window
        (window as { __neurocadChatSystemPrompt__?: string }).__neurocadChatSystemPrompt__ =
          data.system_prompt ?? "";
        // гость (без входа): в панели прячем режимы «мышление/поиск»
        (window as { __neurocadChatGuest__?: boolean }).__neurocadChatGuest__ =
          !data.user || data.user.role === "guest" || data.user.id === 0;
        // панель справа: без кнопок «свернуть/новый чат» и без заголовка
        (window as { __neurocadChatChrome__?: boolean }).__neurocadChatChrome__ = false;
        setConfig(data);
        setError("");
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
    // вход/выход меняет пользователя и гостевой флаг — перечитываем конфиг,
    // иначе старый гостевой ответ перетрёт __neurocadChatGuest__ после логина
  }, [user?.id]);

  if (error) {
    return (
      <div className="chat-dock-note">
        Не удалось открыть ассистента: {error}
      </div>
    );
  }
  if (!config) {
    return <div className="chat-dock-note">Готовим ассистента…</div>;
  }
  if (!config.llm.configured && !agent) {
    // Своего ключа модели нет — вопросы уходят в базу знаний сайта
    // (POST /api/help/ask): лимит 20/час по IP, ответы с источниками.
    return <HelpAskFallback />;
  }
  return (
    <div className="chat-dock-chat">
      <PortedChat />
    </div>
  );
}

/**
 * Чат на базе знаний сайта для установок без своего ключа модели.
 * Вопросы идут в POST /api/help/ask (лимит 20/час по IP, заголовки
 * X-RateLimit-*), ответы — с ссылками на статьи.
 */
function HelpAskFallback() {
  const [items, setItems] = useState<{ q: string; a: string; sources: { title: string; url: string }[]; error?: boolean }[]>([]);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("Бесплатная база знаний: 20 вопросов в час.");

  const submit = async () => {
    const q = value.trim();
    if (!q || busy) return;
    setValue("");
    setBusy(true);
    try {
      const res = await fetch("/api/help/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      const remaining = res.headers.get("X-RateLimit-Remaining");
      setNote(remaining != null ? `Осталось бесплатных вопросов: ${remaining}` : "");
      if (res.ok) {
        const data = (await res.json()) as { answer?: string; sources?: { title: string; url: string }[] };
        setItems((prev) => [...prev, { q, a: data.answer || "", sources: data.sources || [] }]);
      } else {
        let msg = "База знаний недоступна.";
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) msg = data.detail;
        } catch {
          /* не JSON — оставляем общий текст */
        }
        setItems((prev) => [...prev, { q, a: msg, sources: [], error: true }]);
      }
    } catch {
      setItems((prev) => [...prev, { q, a: "Нет доступа к базе знаний — проверьте сеть.", sources: [], error: true }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="chat-dock-chat" style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "12px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="chat-dock-note" style={{ padding: "0 4px" }}>
          Ключ модели не задан — отвечает база знаний сайта.
        </div>
        {items.map((item, i) => (
          <div key={i} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ alignSelf: "flex-end", background: "var(--accent)", color: "#fff", borderRadius: "14px 14px 4px 14px", padding: "8px 12px", fontSize: 14, maxWidth: "85%" }}>
              {item.q}
            </div>
            <div style={{ fontSize: 14, lineHeight: 1.55, color: item.error ? "var(--danger)" : "var(--text)" }}>{item.a}</div>
            {item.sources.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {item.sources.map((s, j) => (
                  <a key={j} href={s.url} target="_blank" rel="noreferrer" style={{ fontSize: 12.5, color: "var(--accent)" }}>
                    {s.title}
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <div style={{ flex: "none", padding: "0 12px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
        {note ? <div style={{ fontSize: 11.5, color: "var(--text-muted)", textAlign: "center" }}>{note}</div> : null}
        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submit();
            }}
            placeholder="Спросите про сервис…"
            style={{ flex: 1, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--bg-elevated)", fontSize: 14 }}
          />
          <button type="button" onClick={() => void submit()} disabled={busy} className="btn btn-primary" style={{ padding: "0 14px" }}>
            {busy ? "…" : "→"}
          </button>
        </div>
      </div>
    </div>
  );
}
