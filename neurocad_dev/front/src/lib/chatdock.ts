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

// ---------------------------------------------------------------------------
// Подавление дока: на экране полноэкранного чата (модуль «Ассистент», /assistent)
// правая панель не нужна — чат уже занимает экран. Экран-владелец ставит
// suppressed=true на время жизни, Layout и ChatDock это видят.
// ---------------------------------------------------------------------------
type SuppressListener = (suppressed: boolean) => void;
const suppressListeners = new Set<SuppressListener>();
let suppressed = false;

/** Скрыт ли док (экран полноэкранного чата). */
export function chatDockSuppressed(): boolean {
  return suppressed;
}

/** Скрыть/показать док из экрана полноэкранного чата. */
export function setChatDockSuppressed(value: boolean): void {
  if (value === suppressed) return;
  suppressed = value;
  for (const fn of suppressListeners) fn(suppressed);
}

/** Подписка на подавление дока. */
export function subscribeChatDockSuppressed(fn: SuppressListener): () => void {
  suppressListeners.add(fn);
  return () => {
    suppressListeners.delete(fn);
  };
}
