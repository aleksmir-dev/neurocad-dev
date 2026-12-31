/**
 * Цели Яндекс Метрики.
 *
 * Счётчик грузится из index.html, здесь только отправка событий.
 * Безопасно вызывать где угодно: если счётчика нет (dev, блокировщик),
 * функция просто ничего не делает.
 */

// Счётчик берётся из env сборки (VITE_YM_COUNTER), иначе — счётчик neurocad.ru.
const _env_counter = Number((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_YM_COUNTER || 0)
const COUNTER_ID = Number.isFinite(_env_counter) && _env_counter > 0 ? _env_counter : 110208617

type GoalName = 'register' | 'login' | 'chat_message' | 'payment' | 'topup'

declare global {
  interface Window {
    ym?: (counter: number, action: string, goal?: string) => void
  }
}

/** Отправить достижение цели. */
export function reachGoal(goal: GoalName, params?: Record<string, unknown>) {
  try {
    if (typeof window === 'undefined' || typeof window.ym !== 'function') return
    window.ym(COUNTER_ID, 'reachGoal', goal)
    if (params) {
      window.ym(COUNTER_ID, 'params', params as unknown as string)
    }
  } catch {
    // метрика не должна ломать приложение
  }
}
