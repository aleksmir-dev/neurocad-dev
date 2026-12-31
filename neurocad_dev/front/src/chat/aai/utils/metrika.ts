/**
 * Цели Яндекс Метрики.
 *
 * Счётчик грузится из index.html, здесь только отправка событий.
 * Безопасно вызывать где угодно: если счётчика нет (dev, блокировщик),
 * функция просто ничего не делает.
 */

// Счётчики neurocad.ru (цели шлём во все): основной 110208617 + 116519144.
// Дополнительные можно задать через env VITE_YM_COUNTER (через запятую).
const DEFAULT_COUNTERS = [110208617, 116519144]
const _env_raw = String((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_YM_COUNTER || "")
const _env_counters = _env_raw
  .split(",")
  .map((x) => Number(x.trim()))
  .filter((n) => Number.isFinite(n) && n > 0)
const COUNTER_IDS: number[] = _env_counters.length ? _env_counters : DEFAULT_COUNTERS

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
    for (const id of COUNTER_IDS) {
      window.ym(id, 'reachGoal', goal)
      if (params) {
        window.ym(id, 'params', params as unknown as string)
      }
    }
  } catch {
    // метрика не должна ломать приложение
  }
}
