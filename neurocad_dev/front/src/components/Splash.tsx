// neurocad_dev/front/src/components/Splash.tsx
//
// Полноэкранная загрузка приложения. Показывается до первого полезного
// рендера (загрузка плагинов, /api/menu, данные страницы): пользователь
// видит анимацию-«атом» в стиле React, а не пустой экран или карточки,
// которые вот-вот исчезнут.

/** Полноэкранная заглушка-загрузка: атом в стиле React + подпись. */
export function Splash({ label = "Загрузка…" }: { label?: string }) {
  return (
    <div className="splash" role="status" aria-live="polite">
      <div className="splash-inner">
        <svg className="splash-logo" viewBox="-11.5 -10.5 23 21" aria-hidden>
          <circle cx="0" cy="0" r="2" />
          <g>
            <ellipse rx="11" ry="4.2" />
            <ellipse rx="11" ry="4.2" transform="rotate(60)" />
            <ellipse rx="11" ry="4.2" transform="rotate(120)" />
          </g>
        </svg>
        <div className="splash-label">{label}</div>
      </div>
    </div>
  );
}
