// neurocad_dev/front/src/lib/theme.ts
//
// Тема интерфейса: светлая / тёмная / системная. Выбор хранится в браузере
// (localStorage) и применяется атрибутом data-theme на <html> — CSS-токены
// в styles.css меняются под тёмную тему. Пользовательская настройка
// (раздел «Настройки» у обычного пользователя).

export type ThemePreference = "light" | "dark" | "system";

/** Ключ localStorage — помним выбор между визитами. */
const THEME_KEY = "nc.theme.v1";

export function readThemePreference(): ThemePreference {
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    /* localStorage недоступен — системная */
  }
  return "system";
}

function systemTheme(): "light" | "dark" {
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function resolveTheme(pref: ThemePreference): "light" | "dark" {
  return pref === "system" ? systemTheme() : pref;
}

/** Применить тему (атрибут на <html> + color-scheme для нативных контролов). */
export function applyTheme(pref: ThemePreference = readThemePreference()): void {
  const theme = resolveTheme(pref);
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme;
}

export function saveThemePreference(pref: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* не сохранилось — не страшно */
  }
  applyTheme(pref);
}

/** Подписка на изменения системной темы (когда выбрано «системная»). */
export function subscribeSystemTheme(onChange: () => void): () => void {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
