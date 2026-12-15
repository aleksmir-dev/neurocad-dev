/**
 * Цели Яндекс Метрики.
 *
 * Счётчик грузится из index.html, здесь только отправка событий.
 * Безопасно вызывать где угодно: если счётчика нет (dev, блокировщик),
 * функция просто ничего не делает.
 */

const COUNTER_ID = 114848572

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
