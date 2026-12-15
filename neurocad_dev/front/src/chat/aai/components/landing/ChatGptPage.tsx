import { useEffect } from 'react'
import './ChatGptPage.css'

type Props = {
  onStart: () => void
  onPricing: () => void
}

/**
 * Посадочная под запросы «аналог chatgpt», «как оплатить chatgpt
 * из россии», «российский аналог chatgpt». Задача — ответить на
 * реальный вопрос человека, а не продать любой ценой.
 */
export default function ChatGptPage({ onStart, onPricing }: Props) {
  useEffect(() => {
    document.title = 'Аналог ChatGPT в России — оплата картой в рублях'
    const desc =
      'Ассистент — аналог ChatGPT на DeepSeek. Оплата картой в рублях, ' +
      'без VPN и зарубежных счетов. 400 млн токенов за 500 ₽, 5 сообщений в день бесплатно.'
    let meta = document.querySelector('meta[name="description"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'description')
      document.head.appendChild(meta)
    }
    meta.setAttribute('content', desc)
  }, [])

  return (
    <div className="cg">
      <header className="cg-head">
        <a
          href="/"
          className="cg-logo"
          onClick={e => { e.preventDefault(); onStart() }}
        >
          Ассистент
        </a>
      </header>

      <main className="cg-main">
        <h1 className="cg-h1">
          Аналог ChatGPT <span>с оплатой в рублях</span>
        </h1>
        <p className="cg-lead">
          <b>Ассистент — не ChatGPT.</b> Это российский чат на модели DeepSeek,
          сделанный как замена: открывается в браузере, оплата картой
          в рублях — без VPN, без зарубежного счёта и без подписки в долларах.
        </p>

        <div className="cg-price">
          <div className="cg-price-num">500 ₽</div>
          <div className="cg-price-note">
            за 30 дней · 400 млн токенов
            <br />
            без суточных лимитов
          </div>
        </div>

        <div className="cg-cta">
          <button className="cg-btn cg-btn-main" onClick={onStart}>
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
          <button className="cg-btn cg-btn-ghost" onClick={onPricing}>
            Что входит
          </button>
        </div>
        <p className="cg-free">5 сообщений в день без регистрации. Регистрация бесплатна, карта не нужна — она понадобится только для подписки Pro.</p>

        <section className="cg-block">
          <h2>Чем отличается от ChatGPT</h2>
          <ul>
            <li>
              <b>Оплата картой РФ.</b> Не нужен зарубежный счёт и посредники.
            </li>
            <li>
              <b>Без VPN.</b> Сайт открывается напрямую.
            </li>
            <li>
              <b>Лимит месячный, а не суточный.</b> 400 млн токенов —
              расходуйте, когда удобно.
            </li>
            <li>
              <b>Голос, картинки, поиск в интернете</b> — в том же чате.
            </li>
          </ul>
        </section>

        <section className="cg-block">
          <h2>Как не попасть к мошенникам</h2>
          <p>
            Поддельные сайты продают «ChatGPT Plus» и «DeepSeek Pro»
            с предоплатой на карту. Настоящий сервис принимает оплату
            только через платёжную систему, а доступ включается сразу.
          </p>
          <p>
            Если с вас списали деньги на стороннем сайте —
            <a href="/not-deepseek">вот что делать</a>.
          </p>
        </section>

        <section className="cg-block">
          <h2>Как начать</h2>
          <ol>
            <li>Откройте чат — 5 сообщений в день бесплатно, без регистрации.</li>
            <li>Понравилось — зарегистрируйтесь: 3 дня Pro в подарок.</li>
            <li>Дальше 500 ₽ в месяц, если нужно больше.</li>
          </ol>
        </section>

        <div className="cg-cta cg-cta-bottom">
          <button className="cg-btn cg-btn-main" onClick={onStart}>
            Открыть чат
          </button>
        </div>
      </main>
    </div>
  )
}
