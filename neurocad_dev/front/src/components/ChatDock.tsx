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

import { useEffect, useRef, useState, type ComponentType } from "react";

import {
  chatDockOpen,
  chatDockStoredOpen,
  chatDockSuppressed,
  setChatDockOpen,
  subscribeChatDock,
  subscribeChatDockSuppressed,
} from "@/lib/chatdock";
import { activeModuleAgent, subscribeModuleAgent } from "@/lib/moduleAgent";
import { useAuth } from "@/lib/auth";
import { useChatWidth } from "@/lib/layoutPrefs";
import {
  loadDeletedSessions,
  newChat,
  removeSession,
  renameSession,
  restoreDeletedSession,
  selectSession,
  useChatStore,
} from "@/chat/aai/services/chat/store.js";
import type { SessionSummary } from "@/chat/aai/services/chat/types.js";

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

  // Экран полноэкранного чата (/assistent) прячет док: чат уже на экране.
  const [suppressed, setSuppressed] = useState<boolean>(() => chatDockSuppressed());
  useEffect(() => {
    const sync = (next: boolean) => setSuppressed(next);
    const unsub = subscribeChatDockSuppressed(sync);
    sync(chatDockSuppressed());
    return unsub;
  }, []);

  // Агент открытого модуля (coder, writer, …) — подпись в шапке чата.
  // multiChat: список диалогов/«Новый чат» показываем только модулям, которые
  // его попросили (например, «Генератор кода»); в остальных — один общий чат.
  const { user, config } = useAuth();
  const isAdmin = Boolean(user && user.role === "admin");
  // гость получает чат-ассистента (техподдержку), если включена настройка chat.guest_chat
  const guestChat = !user && Boolean(config?.chatGuestEnabled);
  const [agent, setAgent] = useState<ReturnType<typeof activeModuleAgent>>(() => activeModuleAgent());
  useEffect(() => {
    const sync = () => setAgent(activeModuleAgent());
    sync();
    return subscribeModuleAgent(sync);
  }, []);
  const agentTitle = agent?.title ?? "";
  const multiChat = Boolean(agent?.multiChat);

  // Разделение чатов: у модуля-агента (coder/writer) свои сессии, у общего чата — свои.
  // Закрыли экран модуля (agent=null) — если в доке осталась сессия агента,
  // переключаемся на общий чат (или начинаем новую общую сессию).
  // deps: activeId/ready — список сессий загружается асинхронно (initChat):
  // без них эффект срабатывал один раз (до загрузки) и проектный чат
  // оставался видимым как «Чат поддержки».
  const chatReady = useChatStore((s) => s.ready);
  const chatActiveId = useChatStore((s) => s.activeId);
  useEffect(() => {
    const st = useChatStore.getState();
    const cur = st.activeId ? st.sessions.find((s) => s.id === st.activeId) : null;
    if (agent === null) {
      if (cur?.agent) {
        const general = st.sessions.find((s) => !s.agent);
        if (general) selectSession(general.id);
        else newChat();
      }
    }
    // При открытом экране модуля-агента выбор чата — за модулем (например,
    // «Генератор кода» сам делает selectSession из навигатора чатов) — не перебиваем.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent?.module, chatReady, chatActiveId]);

  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 960px)").matches;
    localStorage.setItem(narrow ? "neurocad:chat-open-mobile" : "neurocad:chat-open", open ? "1" : "0");
  }, [open]);

  const current = widget.current;
  if (!current) return null;

  // Ассистент платформы (без агента модуля) — администратору и гостю (если
  // включена настройка chat.guest_chat — чат техподдержки); обычному
  // пользователю док доступен лишь как чат модуля (агент).
  // чат поддержки (agent=null) доступен всем: гостю, пользователю, админу

  // Полноэкранный чат модуля — док не нужен.
  if (suppressed) return null;

  // Панель свёрнута — ничего не рисуем: открыть её можно кнопкой «Чат» в
  // шапке (Layout). Отдельной плавающей иконки нет — она мешала контенту.
  if (!open) return null;

  const Widget = current;
  return (
    <>
      {/* на узком экране док — оверлей: подложка (видна только в @media <=960px), клик — закрыть */}
      <div
        className="chat-dock-backdrop"
        aria-hidden="true"
        onClick={() => setChatDockOpen(false)}
      />
      <aside
        className="chat-dock"
        aria-label={agentTitle ? agentTitle : "Чат поддержки"}
        style={{ width: chatWidth }}
      >
      <div
        className="chat-dock-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Ширина чата"
        title="Потяните, чтобы изменить ширину чата"
        onPointerDown={startChatDrag}
      />
      <header className="chat-dock-head">
        {multiChat ? (
          <ChatPicker agentTitle={agentTitle} />
        ) : (
          <div className="chat-dock-heading">
            <span className="chat-dock-title">
              {agentTitle || "Чат поддержки"}
            </span>
          </div>
        )}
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
    </>
  );
}

/**
 * Выбор чата в шапке дока (как в VSCode / Deep Code):
 * кнопка с названием текущего диалога → список чатов, «Новый чат»,
 * переименование (карандаш) и удаление (корзина) у каждого.
 */
function ChatPicker({ agentTitle }: { agentTitle: string }) {
  const sessions = useChatStore((s) => s.sessions);
  const deletedSessions = useChatStore((s) => s.deletedSessions);
  const activeId = useChatStore((s) => s.activeId);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // при открытии меню — подтянуть список удалённых чатов (для восстановления)
  useEffect(() => {
    if (open) void loadDeletedSessions();
  }, [open]);

  // Сессии прямых агентов модулей (coder/writer) не показываем в общем чате:
  // у Кодера — свой навигатор чатов, у общего чата — свои диалоги.
  const ordered = [...sessions]
    .filter((s) => !s.agent)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const active = ordered.find((x) => x.id === activeId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
        setEditingId(null);
        setConfirmDelete(null);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const commitRename = (id: string) => {
    const value = editTitle.trim();
    if (value) renameSession(id, value);
    setEditingId(null);
  };

  return (
    <div className="chat-picker" ref={boxRef}>
      <button
        type="button"
        className="chat-picker-btn"
        onClick={() => setOpen((v) => !v)}
        title="Выбрать чат"
      >
        <span className="chat-picker-name">
          {active ? active.title || "Чат без названия" : "Новый чат"}
        </span>
        {agentTitle ? <span className="chat-dock-agent">· {agentTitle}</span> : null}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <div className="chat-picker-menu" role="menu">
          <button
            type="button"
            className="chat-picker-new"
            onClick={() => {
              newChat();
              setOpen(false);
            }}
          >
            + Новый чат
          </button>
          <div className="chat-picker-list">
            {ordered.length === 0 ? <div className="chat-picker-empty">Чатов пока нет</div> : null}
            {ordered.map((s: SessionSummary) => {
              const title = s.title || "Чат без названия";
              const isActive = s.id === activeId;
              if (editingId === s.id) {
                return (
                  <div key={s.id} className="chat-picker-row chat-picker-row--edit">
                    <input
                      className="chat-picker-input"
                      autoFocus
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onBlur={() => commitRename(s.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRename(s.id);
                        else if (e.key === "Escape") setEditingId(null);
                      }}
                    />
                  </div>
                );
              }
              if (confirmDelete === s.id) {
                return (
                  <div key={s.id} className="chat-picker-row chat-picker-row--confirm">
                    <span className="chat-picker-confirm-text">Удалить «{title}»?</span>
                    <button
                      type="button"
                      className="chat-picker-act chat-picker-act--danger"
                      onClick={() => {
                        void removeSession(s.id).then(() => loadDeletedSessions());
                        setConfirmDelete(null);
                      }}
                    >
                      Удалить
                    </button>
                    <button type="button" className="chat-picker-act" onClick={() => setConfirmDelete(null)}>
                      Нет
                    </button>
                  </div>
                );
              }
              return (
                <div
                  key={s.id}
                  className={`chat-picker-row${isActive ? " chat-picker-row--active" : ""}`}
                  onClick={() => {
                    selectSession(s.id);
                    setOpen(false);
                  }}
                >
                  <span className="chat-picker-row-title">{title}</span>
                  <button
                    type="button"
                    className="chat-picker-act"
                    title="Переименовать"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingId(s.id);
                      setEditTitle(title);
                    }}
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    className="chat-picker-act chat-picker-act--danger"
                    title="Удалить"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDelete(s.id);
                    }}
                  >
                    🗑
                  </button>
                </div>
              );
            })}
          </div>
          {deletedSessions.length > 0 ? (
            <div className="chat-picker-deleted">
              <button
                type="button"
                className="chat-picker-deleted-toggle"
                onClick={() => setShowDeleted((v) => !v)}
              >
                {showDeleted ? "▾" : "▸"} Удалённые ({deletedSessions.length})
              </button>
              {showDeleted ? (
                <div className="chat-picker-list">
                  {deletedSessions.map((s: SessionSummary) => (
                    <div key={s.id} className="chat-picker-row chat-picker-row--deleted">
                      <span className="chat-picker-row-title">{s.title || "Чат без названия"}</span>
                      <button
                        type="button"
                        className="chat-picker-act"
                        title="Восстановить"
                        onClick={(e) => {
                          e.stopPropagation();
                          void restoreDeletedSession(s.id);
                        }}
                      >
                        ↺ Восстановить
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
