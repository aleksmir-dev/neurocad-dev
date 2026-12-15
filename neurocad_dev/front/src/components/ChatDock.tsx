// neurocad_dev/front/src/components/ChatDock.tsx
//
// Место под правую панель ассистента (модуль чата).
//
// Панель показывается, когда модуль чата зарегистрировал виджет через
// `registerChatWidget` — один чат на всех экранах продукта. Открытие и
// закрытие идёт через стор `lib/chatdock.ts`: кнопка «Чат» в шапке (и
// отдельная кнопка-иконка на широком экране, если панель свёрнута)
// переключает её. На узком экране панель выезжает поверх контента
// внутри .shell-main.

import { useEffect, useState, type ComponentType } from "react";

import { setChatDockOpen, subscribeChatDock } from "@/lib/chatdock";

/** Компонент чата (принимает `{}` и рисует чат). */
export type ChatWidget = ComponentType<Record<string, never>>;

let chatWidget: ChatWidget | null = null;
const listeners = new Set<() => void>();

/** Модуль чата регистрирует свой виджет: панель справа покажет его. */
export function registerChatWidget(widget: ChatWidget | null): void {
  chatWidget = widget;
  for (const notify of listeners) notify();
}

function initialOpen(): boolean {
  const narrow = typeof window !== "undefined" && window.matchMedia("(max-width: 960px)").matches;
  if (narrow) return localStorage.getItem("neurocad:chat-open-mobile") === "1";
  return localStorage.getItem("neurocad:chat-open") !== "0";
}

export function ChatDock() {
  // ВНИМАНИЕ: не передавать функцию-компонент напрямую в useState —
  // React примет её за ленивый инициализатор и вызовет (JSX-объект вместо
  // компонента → error #130). Оборачиваем в { current: ... }.
  const [widget, setWidget] = useState<{ current: ChatWidget | null }>({ current: chatWidget });
  const [open, setOpen] = useState(initialOpen);

  useEffect(() => {
    const notify = () => setWidget({ current: chatWidget });
    listeners.add(notify);
    notify();
    return () => {
      listeners.delete(notify);
    };
  }, []);

  // Состояние снаружи (кнопка «Чат» в шапке) → панель.
  useEffect(() => subscribeChatDock((next) => setOpen(next)), []);

  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 960px)").matches;
    localStorage.setItem(narrow ? "neurocad:chat-open-mobile" : "neurocad:chat-open", open ? "1" : "0");
  }, [open]);

  const current = widget.current;
  if (!current) return null;

  // На десктопе при свёрнутой панели — компактная кнопка-иконка; на
  // мобильном её заменяет кнопка «Чат» в шапке (см. Layout).
  if (!open) {
    return (
      <button
        type="button"
        className="chat-fab"
        onClick={() => setChatDockOpen(true)}
        title="Открыть чат"
        aria-label="Открыть чат"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    );
  }

  const Widget = current;
  return (
    <aside className="chat-dock" aria-label="Ассистент">
      <header className="chat-dock-head">
        <span className="chat-dock-title">Ассистент</span>
        <button type="button" className="chat-dock-close" onClick={() => setChatDockOpen(false)} title="Свернуть">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <div className="chat-dock-body">
        <Widget />
      </div>
    </aside>
  );
}
