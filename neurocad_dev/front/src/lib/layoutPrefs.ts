// neurocad_dev/front/src/lib/layoutPrefs.ts
//
// Размеры/видимость панелей оболочки (VS Code-стиль): ширина левого меню,
// скрыто ли оно, ширина правой панели чата. Хранятся в localStorage, чтобы
// пережить перезагрузку.

import { useCallback, useEffect, useState } from "react";

export const SIDEBAR_DEFAULT = 232;
export const SIDEBAR_MIN = 180;
export const SIDEBAR_MAX = 420;

export const CHAT_DEFAULT = 380;
export const CHAT_MIN = 300;
export const CHAT_MAX = 720;

const SIDEBAR_W_KEY = "neurocad:sidebar-width";
const SIDEBAR_HIDDEN_KEY = "neurocad:sidebar-hidden";
const CHAT_W_KEY = "neurocad:chat-width";

function readNumber(key: string, fallback: number): number {
  try {
    const raw = Number(localStorage.getItem(key));
    return Number.isFinite(raw) && raw > 0 ? raw : fallback;
  } catch {
    return fallback;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Ширина меню слева + признак «скрыто» + ручка-перетаскивание. */
export function useSidebarLayout() {
  const [width, setWidth] = useState(() =>
    clamp(readNumber(SIDEBAR_W_KEY, SIDEBAR_DEFAULT), SIDEBAR_MIN, SIDEBAR_MAX),
  );
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_HIDDEN_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_W_KEY, String(Math.round(width)));
    } catch {
      /* private mode */
    }
  }, [width]);
  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_HIDDEN_KEY, hidden ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [hidden]);

  const startDrag = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = width;
      const onMove = (move: PointerEvent) => {
        setWidth(clamp(startWidth + (move.clientX - startX), SIDEBAR_MIN, SIDEBAR_MAX));
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      };
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [width],
  );

  return { width, hidden, setHidden, startDrag };
}

/** Ширина правой панели чата + ручка-перетаскивание (тянем за левый край). */
export function useChatWidth() {
  const [width, setWidth] = useState(() =>
    clamp(readNumber(CHAT_W_KEY, CHAT_DEFAULT), CHAT_MIN, CHAT_MAX),
  );
  useEffect(() => {
    try {
      localStorage.setItem(CHAT_W_KEY, String(Math.round(width)));
    } catch {
      /* ignore */
    }
  }, [width]);

  const startDrag = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = width;
      const max = Math.min(CHAT_MAX, Math.round(window.innerWidth * 0.6));
      const onMove = (move: PointerEvent) => {
        // панель справа: тянем влево — шире
        setWidth(clamp(startWidth - (move.clientX - startX), CHAT_MIN, max));
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      };
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [width],
  );

  return { width, startDrag };
}
