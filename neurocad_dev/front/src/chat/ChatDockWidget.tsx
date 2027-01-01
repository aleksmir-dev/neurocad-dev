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
    return (
      <div className="chat-dock-note">
        Ключ модели не задан. Администратор вводит его в <b>Настройки → ИИ</b> — это
        общий ключ, в браузер он не попадает.
      </div>
    );
  }
  return (
    <div className="chat-dock-chat">
      <PortedChat />
    </div>
  );
}
