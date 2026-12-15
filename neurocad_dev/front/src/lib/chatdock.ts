// neurocad_dev/front/src/lib/chatdock.ts
//
// Кнопка «Чат» в шапке и панель чата справа (ChatDock) говорят через этот
// маленький стор: toggle/open/close. На мобильном кнопка в шапке заменяет
// круглый FAB — открывает и закрывает панель.

export type ChatDockListener = (open: boolean) => void;

const listeners = new Set<ChatDockListener>();
let currentOpen = false;

export function chatDockOpen(): boolean {
  return currentOpen;
}

export function setChatDockOpen(open: boolean): void {
  if (open === currentOpen) return;
  currentOpen = open;
  for (const fn of listeners) fn(open);
}

export function subscribeChatDock(fn: ChatDockListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
