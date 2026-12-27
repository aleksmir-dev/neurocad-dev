// neurocad_dev/front/src/chat/FullChatScreen.tsx
//
// Полноэкранный чат assistent-ai.ru (как /chat на assistent-ai.ru):
//   • сайдбар со списком диалогов (Sider),
//   • приветствие «Здравствуйте! Я ваш персональный ассистент…»,
//   • поле ввода, история, стрим.
//
// Экран модуля «Ассистент» (/assistent) регистрирует его через
// @neurocad/module-entry. Использует тот же чат-стор, что и док справа:
// сообщение, отправленное в доке, и ответ модели сразу видны здесь.
// Пока экран открыт, правый док (ChatDock) скрыт — чат уже на весь экран.

import { useEffect } from "react";

import { App as PortedChat } from "../chat/aai/app/App";
import "../chat/aai/app/theme.css";
import { useSettings } from "../chat/aai/services/settings.js";
import { setChatDockSuppressed } from "../lib/chatdock";

export function FullChatScreen() {
  // Полный режим: chrome (шапка/сайдбар) как на assistent-ai.ru. Выставляем
  // синхронно до рендера PortedChat — App читает флаг при рендере (док мог
  // ранее выставить его в false).
  (window as { __neurocadChatChrome__?: boolean }).__neurocadChatChrome__ = true;

  // правый док на этом экране не нужен; полный чат рисует свою боковую панель
  useEffect(() => {
    setChatDockSuppressed(true);
    return () => setChatDockSuppressed(false);
  }, []);

  // подсказка роли и признак гостя — с сервера (/chat/config), как в доке
  useEffect(() => {
    let alive = true;
    fetch("/api/chat/config", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: { system_prompt?: string; user?: { id: number; role: string } }) => {
        if (!alive) return;
        (window as { __neurocadChatSystemPrompt__?: string }).__neurocadChatSystemPrompt__ =
          data.system_prompt ?? "";
        (window as { __neurocadChatGuest__?: boolean }).__neurocadChatGuest__ =
          !data.user || data.user.role === "guest" || data.user.id === 0;
      })
      .catch(() => {
        /* необязательно: чат поднимется и без подсказки */
      });
    return () => {
      alive = false;
    };
  }, []);

  // сайдбар чатов должен быть развёрнут (док принудительно прячет его)
  const siderCollapsed = useSettings((s) => s.siderCollapsed);
  useEffect(() => {
    if (siderCollapsed) useSettings.setState({ siderCollapsed: false });
  }, [siderCollapsed]);

  return (
    <div className="chat-fullscreen">
      <div className="chat-fullscreen-inner">
        <PortedChat />
      </div>
    </div>
  );
}
