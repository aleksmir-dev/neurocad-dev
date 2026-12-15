import { useEffect } from 'react'
import './NotDeepSeek.css'

type Props = {
  onBack: () => void
}

/**
 * Страница-разъяснение для тех, кто заплатил мошенникам за
 * «DeepSeek Pro». Официально у DeepSeek нет платных подписок —
 * этот тариф продают поддельные сайты.
 */
export default function NotDeepSeek({ onBack }: Props) {
  useEffect(() => {
    document.title = 'Аналог DeepSeek — Ассистент: как не попасть к мошенникам'
  }, [])

  return (
    <div className="nd">
      <header className="nd-head">
        <a href="/" onClick={e => { e.preventDefault(); onBack() }} className="nd-logo">
          Ассистент
        </a>
      </header>

      <main className="nd-main">
        <h1>Аналог DeepSeek — Ассистент</h1>
        <p className="nd-lead">
          Ассистент — аналог DeepSeek на той же модели: голос, картинки,
          поиск и оплата картой в рублях. Это не официальный DeepSeek,
          их подписки мы не продаём.
        </p>

        <section className="nd-alert">
          <b>«DeepSeek Pro» не существует</b>
          <p>
            Официально у DeepSeek нет платных подписок для пользователей —
            это указано на их сайте. Тарифы «DeepSeek Pro», «Premium»,
            «внутренний доступ» продают мошеннические сайты.
          </p>
        </section>

        <h2>Если с вас списали деньги</h2>
        <ol>
          <li>
            <b>Позвоните в банк</b> и заявите спорную операцию
            (chargeback). Скажите: «списание за услугу, которую не оказывали».
          </li>
          <li>
            <b>Сохраните доказательства:</b> скриншоты сайта, письма,
            чеки, номер операции в банке.
          </li>
          <li>
            <b>Подайте заявление в полицию</b> — 102 или через сайт МВД.
            Для мошенничества это основание вернуть деньги по решению суда.
          </li>
          <li>
            <b>Заблокируйте карту</b>, если вводили её данные на
            незнакомом сайте.
          </li>
        </ol>

        <h2>Как отличить подделку</h2>
        <ul>
          <li>Официальные адреса DeepSeek — только <b>deepseek.com</b> и <b>deepseek.cn</b>.</li>
          <li>Если просят оплатить «доступ», «лимит» или «Pro» — это не DeepSeek.</li>
          <li>Подозрительные домены: <code>deepsek.com</code>, <code>deepseek-chat.cn</code> и похожие.</li>
        </ul>

        <h2>Что делает Ассистент</h2>
        <p>
          Мы подключаем официальный API DeepSeek и добавляем то, чего нет
          в самом DeepSeek: голосовой ввод, картинки, поиск в интернете
          и оплату картой в рублях. Стоимость — 500 ₽ в месяц, оплата
          только на сайте <b>assistent-ai.ru</b>. Мы никогда не звоним
          и не просим данные карты по телефону.
        </p>

        <div className="nd-cta">
          <a href="/tokens" className="nd-btn">Посмотреть, что мы предлагаем</a>
        </div>

        <p className="nd-note">
          Вопросы — support@aleksmir.ru
        </p>
      </main>
    </div>
  )
}
