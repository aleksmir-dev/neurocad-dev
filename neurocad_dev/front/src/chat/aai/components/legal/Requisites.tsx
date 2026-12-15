// src/components/legal/Requisites.tsx
// Страница реквизитов — обязательна для подключения платежей (ЮKassa):
// на сайте должен быть указан ИНН самозанятого, описание услуг,
// цены, порядок оплаты и возврата, контакты.


import type { CSSProperties } from 'react'

const CELL1: CSSProperties = {
  padding: '9px 12px', borderBottom: '1px solid #eef0f4',
  color: '#6b7280', width: '38%', verticalAlign: 'top',
}
const CELL2: CSSProperties = {
  padding: '9px 12px', borderBottom: '1px solid #eef0f4',
}
const LINKSTYLE: CSSProperties = {
  border: 'none', background: 'none', color: '#3b5bdb',
  fontSize: 15.5, cursor: 'pointer', padding: 0, fontFamily: 'inherit',
}

export function Requisites({ onNavigate }: { onNavigate: (p: string) => void }) {
  return (
    <div data-scroll-layout style={{
      minHeight: '100vh', background: '#fff', padding: '28px 16px 60px',
      fontFamily: '-apple-system, Segoe UI, Roboto, Arial, sans-serif',
      color: '#1f2328', lineHeight: 1.68,
    }}>
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <button type="button" onClick={() => onNavigate('/')} style={{
          border: 'none', background: 'none', color: '#3b5bdb',
          fontSize: 15, cursor: 'pointer', padding: 0, marginBottom: 18,
          fontFamily: 'inherit',
        }}>
          ← На главную
        </button>

        <h1 style={{ fontSize: 27, fontWeight: 700, margin: "0 0 22px" }}>Реквизиты и информация о сервисе</h1>

        <h2 style={{ fontSize: 19, fontWeight: 650, margin: "28px 0 10px" }}>Исполнитель</h2>
        <table style={{ width: "100%", borderCollapse: "collapse", margin: "0 0 14px", fontSize: 15 }}>
          <tbody>
            <tr><td style={CELL1}>Статус</td><td style={CELL2}>Самозанятый (плательщик налога на профессиональный доход)</td></tr>
            <tr><td style={CELL1}>ФИО</td><td style={CELL2}>Смирнов Алексей Владимирович</td></tr>
            <tr><td style={CELL1}>ИНН</td><td style={CELL2}><b>233501934139</b></td></tr>
            <tr><td style={CELL1}>Город</td><td style={CELL2}>Челябинск</td></tr>
            <tr><td style={CELL1}>Сайт</td><td style={CELL2}>https://assistent-ai.ru</td></tr>
            <tr><td style={CELL1}>Электронная почта</td><td style={CELL2}>admin@assistent-ai.ru</td></tr>
          </tbody>
        </table>

        <p style={{ margin: "0 0 12px", fontSize: 15.5 }}>
          Услуги оказываются в соответствии с законодательством Российской Федерации.
          Чеки об оплате формируются в приложении «Мой налог» и направляются
          на адрес электронной почты, указанный при оплате.
        </p>

        <h2 style={{ fontSize: 19, fontWeight: 650, margin: "28px 0 10px" }}>Услуги и цены</h2>
        <p style={{ margin: "0 0 12px", fontSize: 15.5 }}>Сервис Ассистент — доступ к ИИ-ассистенту на основе модели DeepSeek через веб-интерфейс.</p>
        <table style={{ width: "100%", borderCollapse: "collapse", margin: "0 0 14px", fontSize: 15 }}>
          <tbody>
            <tr><td style={{ ...CELL1, fontWeight: 700 }}>Услуга</td><td style={{ ...CELL1, fontWeight: 700 }}>Цена</td></tr>
            <tr><td style={CELL1}>Бесплатный доступ — 5 сообщений в день</td><td style={CELL2}>0 ₽</td></tr>
            <tr><td style={CELL1}>Подписка PRO на 1 месяц — лимит 400 000 000 токенов, без суточных ограничений</td><td style={CELL2}>500 ₽</td></tr>
          </tbody>
        </table>
        <p style={{ margin: "0 0 12px", fontSize: 15.5 }}>
          <b>Все дополнительные функции входят в лимит токенов тарифа:</b>{' '}
          распознавание речи, поиск в интернете и генерация изображений
          расходуют токены месячного лимита PRO. Отдельная плата за них
          не взимается.
        </p>
        <p style={{ margin: "0 0 12px", fontSize: 15.5 }}>
          Стоимость указана в рублях Российской Федерации и включает все применимые налоги.
        </p>

        <h2 style={{ fontSize: 19, fontWeight: 650, margin: "28px 0 10px" }}>Порядок получения услуги</h2>
        <p style={{ margin: "0 0 12px", fontSize: 15.5 }}>
          Услуга оказывается в электронном виде и не требует доставки.
          После оплаты платёжный сервис выдаёт <b>код активации</b>.
          Код необходимо ввести в поле активации в личном кабинете
          на сайте https://assistent-ai.ru — после ввода кода тариф PRO
          включается. Автоматической активации без ввода кода нет.
          Подписка действует в течение оплаченного периода с момента
          активации и не продлевается автоматически.
        </p>

        <h2 style={{ fontSize: 19, fontWeight: 650, margin: "28px 0 10px" }}>Способы оплаты</h2>
        <p style={{ margin: "0 0 12px", fontSize: 15.5 }}>
          Оплата производится банковскими картами платёжных систем Visa, Mastercard,
          МИР через сервис приёма платежей ЮKassa. Данные карты обрабатываются
          на стороне платёжного сервиса и на стороне Исполнителя не хранятся.
        </p>

        <h2 style={{ fontSize: 19, fontWeight: 650, margin: "28px 0 10px" }}>Возврат средств</h2>
        <p style={{ margin: "0 0 12px", fontSize: 15.5 }}>
          Пользователь вправе отказаться от услуги и запросить возврат денежных средств
          в течение 7 (семи) календарных дней с даты оплаты, если услуга не была
          использована. Для возврата направьте письмо на admin@assistent-ai.ru
          с указанием адреса электронной почты и даты платежа.
        </p>
        <p style={{ margin: "0 0 12px", fontSize: 15.5 }}>
          Возврат осуществляется тем же способом, которым была произведена оплата,
          в срок до 10 (десяти) рабочих дней с момента получения заявления.
        </p>

        <h2 style={{ fontSize: 19, fontWeight: 650, margin: "28px 0 10px" }}>Документы</h2>
        <p style={{ margin: "0 0 12px", fontSize: 15.5 }}>
          <button type="button" onClick={() => onNavigate('/rules')} style={LINKSTYLE}>
            Пользовательское соглашение
          </button>
          {' · '}
          <button type="button" onClick={() => onNavigate('/policy')} style={LINKSTYLE}>
            Политика конфиденциальности
          </button>
        </p>

        <h2 style={{ fontSize: 19, fontWeight: 650, margin: "28px 0 10px" }}>Контакты</h2>
        <p style={{ margin: "0 0 12px", fontSize: 15.5 }}>
          По всем вопросам, включая вопросы оплаты и возврата:
          <br />
          Электронная почта: <b>admin@assistent-ai.ru</b>
          <br />
          Телефон: не указан
          <br />
          Юридический адрес: г. Челябинск (самозанятый)
        </p>

        <p style={{ margin: "30px 0 0", fontSize: 13.5, color: "#8a8f99" }}>Обновлено: 3 декабря 2026 года</p>
      </div>
    </div>
  )
}
