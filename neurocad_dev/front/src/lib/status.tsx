// neurocad_dev/front/src/lib/status.tsx
//
// Строка контекста в statusbar внизу оболочки (как в VS Code).
// Страница (Навигатор, Пользователи, Роли, Настройки, Профиль) кладёт свой
// контекст: пространство/права/число элементов. Если страница ничего не
// положила — в статусбаре пусто.

import { createContext, useContext, useEffect } from "react";
import type { ReactNode } from "react";

type StatusSetter = (text: string) => void;

const StatusContext = createContext<StatusSetter | null>(null);

/** Внутри Layout: страница пишет в статусбар свой контекст. */
export function useStatusLine(text: string | null | undefined): void {
  const setStatus = useContext(StatusContext);
  useEffect(() => {
    if (!setStatus) return;
    setStatus(text ?? "");
    return () => setStatus("");
  }, [setStatus, text]);
}

export const StatusProvider = StatusContext.Provider;
