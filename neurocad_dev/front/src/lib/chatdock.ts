// neurocad_dev/front/src/lib/chatdock.ts
//
// Состояние панели чата справа (ChatDock) и кнопки «Чат» в шапке — ОДИН стор.
// Панель и кнопка читают одно и то же состояние: кнопка всегда знает, открыта
// ли панель, и переключает её (открыта → скрыть, скрыта → открыть).
//
// Положение «открыт/закрыт» запоминается в localStorage: гость открыл чат на
// планшете/телефоне — при следующем заходе он остаётся открытым. По умолчанию
// на планшете/телефоне чат скрыт, на широком экране — открыт.

export type ChatDockListener = (open: boolean) => void;

const listeners = new Set<ChatDockListener>();

//: Планшет/телефон (включая ландшафтный планшет ~1000px) — чат-оверлей.
const CHAT_NARROW_QUERY = "(max-width: 1024px)";
//: Положение чата «открыт/закрыт» — одно на все размеры экрана.
const CHAT_OPEN_KEY = "neurocad:chat-open";

/** Планшет/телефон: чат рисуется оверлеем и по умолчанию скрыт. */
export function chatDockNarrow(): boolean {
  return typeof window !== "undefined" && window.matchMedia(CHAT_NARROW_QUERY).matches;
}

/** Открыт ли чат: localStorage → иначе дефолт по ширине экрана. */
export function chatDockStoredOpen(): boolean {
  try {
    const saved = localStorage.getItem(CHAT_OPEN_KEY);
    if (saved === "1") return true;
    if (saved === "0") return false;
  } catch {
    /* localStorage недоступен — дефолт по ширине экрана */
  }
  // Планшет/телефон: скрыт, пока гость сам его не открыл.
  // Широкий экран: открыт.
  return !chatDockNarrow();
}

let currentOpen: boolean | null = null;

export function chatDockOpen(): boolean {
  if (currentOpen === null) currentOpen = chatDockStoredOpen();
  return currentOpen;
}

function persistChatDock(open: boolean): void {
  try {
    localStorage.setItem(CHAT_OPEN_KEY, open ? "1" : "0");
  } catch {
    /* localStorage недоступен — запомним в памяти до перезагрузки */
  }
}

export function setChatDockOpen(open: boolean): void {
  if (currentOpen === null) currentOpen = chatDockStoredOpen();
  if (open === currentOpen) return;
  currentOpen = open;
  persistChatDock(open);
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
