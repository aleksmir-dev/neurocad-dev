// neurocad_dev/front/src/components/ChatDock.tsx
//
// Место под правую панель ассистента (модуль чата).
//
// Пока модуля чата в библиотеке нет — панель пустая и не рисуется. Когда
// модуль появится (см. задачу «чат DeepSeek справа»), он зарегистрирует
// виджет через `registerChatWidget` и панель покажет ОДИН чат на всех
// экранах продукта. На узком экране панель открывается кнопкой (FAB).

import { useEffect, useState, type ComponentType } from "react";

/** Компонент чата (принимает `{}` и рисует чат). */
export type ChatWidget = ComponentType<Record<string, never>>;

let chatWidget: ChatWidget | null = null;
const listeners = new Set<() => void>();

/** Модуль чата регистрирует свой виджет: панель справа покажет его. */
export function registerChatWidget(widget: ChatWidget | null): void {
  chatWidget = widget;
  for (const notify of listeners) notify();
}

export function ChatDock() {
  // ВНИМАНИЕ: не передавать функцию-компонент напрямую в useState —
  // React примет её за ленивый инициализатор и вызовет (JSX-объект вместо
  // компонента → error #130). Оборачиваем в { current: ... }.
  const [widget, setWidget] = useState<{ current: ChatWidget | null }>({ current: chatWidget });
  // На узком экране чат изначально свёрнут: открывается кнопкой (FAB).
  const isNarrow = () => typeof window !== "undefined" && window.matchMedia("(max-width: 960px)").matches;
  const [open, setOpen] = useState(() => {
    if (isNarrow()) return localStorage.getItem("neurocad:chat-open-mobile") === "1";
    return localStorage.getItem("neurocad:chat-open") !== "0";
  });

  useEffect(() => {
    const notify = () => setWidget({ current: chatWidget });
    listeners.add(notify);
    notify();
    return () => {
      listeners.delete(notify);
    };
  }, []);

  useEffect(() => {
    if (isNarrow()) {
      localStorage.setItem("neurocad:chat-open-mobile", open ? "1" : "0");
    } else {
      localStorage.setItem("neurocad:chat-open", open ? "1" : "0");
    }
  }, [open]);

  const current = widget.current;
  if (!current) return null;

  if (!open) {
    return (
      <button type="button" className="chat-fab" onClick={() => setOpen(true)} title="Открыть ассистента">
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
        <button type="button" className="chat-dock-close" onClick={() => setOpen(false)} title="Свернуть">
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
