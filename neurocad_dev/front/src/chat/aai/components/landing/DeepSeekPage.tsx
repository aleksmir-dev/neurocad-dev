import { useEffect } from 'react'
import './DeepSeekPage.css'

type Props = {
  onStart: () => void
  onPricing: () => void
}

/**
 * Посадочная под запросы «deepseek лимиты», «deepseek достигнут лимит»,
 * «чем заменить deepseek». Отвечаем на реальную проблему: с 15 ноября
 * 2026 у бесплатного чата появились дневная квота, потолок в ~40 000
 * знаков и запрет продолжать старые диалоги.
 */
export default function DeepSeekPage({ onStart, onPricing }: Props) {
  useEffect(() => {
    try {
      sessionStorage.setItem('chatSource', 'deepseek')
    } catch {
      // приватный режим — не критично
    }
    document.title = 'DeepSeek без лимитов — 400 млн токенов за 500 ₽'
    const desc =
      'DeepSeek ввёл дневные квоты и режет текст до 40 000 знаков. ' +
      'Ассистент — тот же DeepSeek без квот: 400 млн токенов, PDF-сканы, ' +
      'фото и голос. Оплата картой в рублях, без VPN.'
    let meta = document.querySelector('meta[name="description"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'description')
      document.head.appendChild(meta)
    }
    meta.setAttribute('content', desc)
  }, [])

  return (
    <div className="ds">
      <header className="ds-head">
        <a
          href="/"
          className="ds-logo"
          onClick={e => { e.preventDefault(); onStart() }}
        >
          Ассистент
        </a>
      </header>

      <main className="ds-main">
        <h1 className="ds-h1">
          DeepSeek без дневных лимитов
        </h1>
        <p className="ds-lead">
          С 15 ноября 2026 бесплатный чат DeepSeek получил дневную квоту,
          потолок примерно в 40 000 знаков на одно сообщение и запрет
          продолжать диалоги, неактивные больше недели. Ассистент —
          та же модель, но без этих ограничений.
        </p>

        <section className="ds-compare">
          <div className="ds-col ds-col-bad">
            <h3>Бесплатный чат</h3>
            <ul>
              <li>Дневная квота кончается за 1–2 часа работы</li>
              <li>Сообщение режется примерно на 40 000 знаков</li>
              <li>Старые диалоги недоступны</li>
            </ul>
          </div>
          <div className="ds-col ds-col-good">
            <h3>Ассистент — 500 ₽</h3>
            <ul>
              <li><b>400 млн токенов в месяц</b> без суточных квот</li>
              <li>PDF-сканы, фото и DOCX читаются целиком</li>
              <li>Все чаты хранятся и открываются всегда</li>
            </ul>
          </div>
        </section>

        <div className="ds-price">
          <div className="ds-price-num">500 ₽</div>
          <div className="ds-price-note">
            за 30 дней · 400 млн токенов
            <br />
            голос, файлы, поиск — всё включено
          </div>
        </div>

        <div className="ds-cta">
          <button className="ds-btn ds-btn-main" onClick={onStart}>
            <span style={{ display: 'block' }}>Попробовать бесплатно</span>
            <span
              style={{
                display: 'block', marginTop: 4, fontSize: 13,
                fontWeight: 600, color: '#dfe6ff',
              }}
            >
              🎁 3 дня Pro в подарок
            </span>
          </button>
          <button className="ds-btn ds-btn-ghost" onClick={onPricing}>
            Что входит
          </button>
        </div>
        <p className="ds-free">
          5 сообщений в день без регистрации. Регистрация бесплатна и даёт
          3 дня Pro в подарок — карта не нужна.
        </p>

        <section className="ds-block">
          <h2>Что Ассистент делает лучше</h2>
          <ul>
            <li>
              <b>Длинные документы.</b> Загрузите PDF, скан договора или
              методички — модель прочитает содержимое и ответит по нему.
            </li>
            <li>
              <b>Голос вместо печати.</b> Продиктуйте вопрос — Ассистент
              распознает речь и ответит текстом.
            </li>
            <li>
              <b>Всё в одном чате.</b> Текст, файлы, картинки и голос —
              без переключения между сервисами.
            </li>
            <li>
              <b>Без VPN и зарубежной карты.</b> Сайт открывается напрямую,
              оплата картой в рублях.
            </li>
          </ul>
        </section>

        <section className="ds-block">
          <h2>Чем это не является</h2>
          <p>
            Ассистент — не официальный DeepSeek и не связан с ним. Мы
            подключаемся к их API и добавляем то, чего нет в бесплатном
            чате. Поэтому у нас платно, а у них — квота.
          </p>
        </section>

        <div className="ds-cta ds-cta-bottom">
          <button className="ds-btn ds-btn-main" onClick={onStart}>
            Открыть чат
          </button>
        </div>
      </main>
    </div>
  )
}
