import { useEffect } from 'react'
import './TokensPage.css'

type Props = {
  onStart: () => void
  onPricing: () => void
}

/**
 * Посадочная страница под рекламные запросы
 * «deepseek токены купить», «deepseek лимит чата».
 * Задача — сразу показать цену и кнопку, без прокрутки по лендингу.
 */
export default function TokensPage({ onStart, onPricing }: Props) {
  useEffect(() => {
    document.title = 'Токены DeepSeek — 400 млн в месяц за 500 ₽'
    const meta = document.querySelector('meta[name="description"]')
    const content =
      'Чат DeepSeek без суточных лимитов: 400 млн токенов в месяц за 500 ₽. ' +
      'Оплата картой в рублях, код, учёба и расчёты с источниками.'
    if (meta) {
      meta.setAttribute('content', content)
    } else {
      const tag = document.createElement('meta')
      tag.name = 'description'
      tag.content = content
      document.head.appendChild(tag)
    }
  }, [])

  return (
    <div className="tk">
      <header className="tk-head">
        <a className="tk-logo" href="/" onClick={e => { e.preventDefault(); onStart() }}>
          Ассистент
        </a>
      </header>

      <main className="tk-main">
        <h1 className="tk-h1">
          Токены DeepSeek: <span>400 млн в месяц</span> за 500 ₽
        </h1>
        <p className="tk-sub">
          Чат DeepSeek в браузере. Без суточных лимитов, без зарубежной карты,
          без VPN. Оплата картой в рублях.
        </p>

        <div className="tk-price">
          <div className="tk-price-num">500 ₽</div>
          <div className="tk-price-note">
            за 30 дней · 400 млн токенов
            <br />
            это около 10 копеек за вопрос
          </div>
        </div>

        <div className="tk-cta">
          <button className="tk-btn tk-btn-main" onClick={onStart}>
            Открыть чат
          </button>
          <button className="tk-btn tk-btn-ghost" onClick={onPricing}>
            Посмотреть тариф
          </button>
        </div>
        <div className="tk-gift">
          <b>🎁 3 дня Pro в подарок</b>
          <span>
            Зарегистрируйтесь и подтвердите почту — получите 3 дня полного Pro:
            голос, картинки, поиск и 40 млн токенов. Карта не нужна.
          </span>
        </div>
        <p className="tk-free">Без регистрации — 5 сообщений в день. Регистрация бесплатна и даёт 3 дня Pro в подарок — карта не нужна.</p>

        <section className="tk-facts">
          <div className="tk-fact">
            <b>400 млн</b>
            <span>токенов в месяц</span>
          </div>
          <div className="tk-fact">
            <b>0 ₽</b>
            <span>чтобы попробовать</span>
          </div>
          <div className="tk-fact">
            <b>₽</b>
            <span>оплата в рублях</span>
          </div>
        </section>

        <section className="tk-why">
          <h2>Зачем это нужно</h2>
          <ul>
            <li>
              <b>Лимит кончился к обеду?</b> Здесь лимит месячный — 400 млн
              токенов. На рабочий день программиста хватает с запасом.
            </li>
            <li>
              <b>Нужна зарубежная карта?</b> Нет. Одна оплата картой в рублях.
            </li>
            <li>
              <b>Ответ «всё зависит от факторов»?</b> Ассистент считает:
              показывает формулу, числа и источник.
            </li>
          </ul>
        </section>

        <section className="tk-how">
          <h2>Как это работает</h2>
          <ol>
            <li>Откройте чат — 5 сообщений в день бесплатно.</li>
            <li>Если понравилось, пополните личный счёт на 500 ₽.</li>
            <li>Тариф Pro включится сам — на 30 дней.</li>
          </ol>
          <p className="tk-note">
            Чек самозанятого приходит на почту автоматически, с копией чека
            вложением.
          </p>
        </section>

        <div className="tk-cta tk-cta-bottom">
          <button className="tk-btn tk-btn-main" onClick={onStart}>
            Открыть чат
          </button>
        </div>
      </main>
    </div>
  )
}
