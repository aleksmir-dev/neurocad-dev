// neurocad_dev/front/src/lib/chatdock.ts
//
// Состояние панели чата справа (ChatDock) и кнопки «Чат» в шапке — ОДИН стор.
// Панель и кнопка читают одно и то же состояние: кнопка всегда знает, открыта
// ли панель, и переключает её (открыта → скрыть, скрыта → открыть).
// Начальное состояние читается из localStorage (его же пишет ChatDock).

export type ChatDockListener = (open: boolean) => void;

const listeners = new Set<ChatDockListener>();

function isNarrow(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 960px)").matches;
}

/** Открыт ли чат: на узком экране — своё запоминание, на широком — своё. */
export function chatDockStoredOpen(): boolean {
  try {
    if (isNarrow()) return localStorage.getItem("neurocad:chat-open-mobile") === "1";
    return localStorage.getItem("neurocad:chat-open") !== "0";
  } catch {
    return true;
  }
}

let currentOpen: boolean | null = null;

export function chatDockOpen(): boolean {
  if (currentOpen === null) currentOpen = chatDockStoredOpen();
  return currentOpen;
}

export function setChatDockOpen(open: boolean): void {
  if (currentOpen === null) currentOpen = chatDockStoredOpen();
  if (open === currentOpen) return;
  currentOpen = open;
  for (const fn of listeners) fn(open);
}

/** Переключить: открыт → скрыть, скрыт → открыть. */
export function toggleChatDock(): void {
  setChatDockOpen(!chatDockOpen());
}

export function subscribeChatDock(fn: ChatDockListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
