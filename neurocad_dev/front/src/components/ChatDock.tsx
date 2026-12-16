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

import { chatDockOpen, chatDockStoredOpen, setChatDockOpen, subscribeChatDock } from "@/lib/chatdock";
import { activeModuleAgent, subscribeModuleAgent } from "@/lib/moduleAgent";
import { useChatWidth } from "@/lib/layoutPrefs";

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
  // Состояние инициализируем в сторе, чтобы кнопка «Чат» в шапке видела то же.
  setChatDockOpen(chatDockStoredOpen());
  return chatDockOpen();
}

export function ChatDock() {
  // ВНИМАНИЕ: не передавать функцию-компонент напрямую в useState —
  // React примет её за ленивый инициализатор и вызовет (JSX-объект вместо
  // компонента → error #130). Оборачиваем в { current: ... }.
  const [widget, setWidget] = useState<{ current: ChatWidget | null }>({ current: chatWidget });
  // ширина панели (ручка на левом краю, перетаскивание)
  const { width: chatWidth, startDrag: startChatDrag } = useChatWidth();
  const [open, setOpen] = useState<boolean>(() => {
    // Не вызываем setState чужого стора в рендере: инициализируем синхронно.
    return initialOpen();
  });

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

  // Агент открытого модуля (coder, writer, …) — подпись в шапке чата.
  const [agentTitle, setAgentTitle] = useState<string>("");
  useEffect(() => {
    const sync = () => setAgentTitle(activeModuleAgent()?.title ?? "");
    sync();
    return subscribeModuleAgent(sync);
  }, []);

  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 960px)").matches;
    localStorage.setItem(narrow ? "neurocad:chat-open-mobile" : "neurocad:chat-open", open ? "1" : "0");
  }, [open]);

  const current = widget.current;
  if (!current) return null;

  // Панель свёрнута — ничего не рисуем: открыть её можно кнопкой «Чат» в
  // шапке (Layout). Отдельной плавающей иконки нет — она мешала контенту.
  if (!open) return null;

  const Widget = current;
  return (
    <aside className="chat-dock" aria-label="Ассистент" style={{ width: chatWidth }}>
      <div
        className="chat-dock-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Ширина чата"
        title="Потяните, чтобы изменить ширину чата"
        onPointerDown={startChatDrag}
      />
      <header className="chat-dock-head">
        <span className="chat-dock-title">
          Ассистент
          {agentTitle ? <span className="chat-dock-agent">· {agentTitle}</span> : null}
        </span>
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
