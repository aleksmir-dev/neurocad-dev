// src/components/partner/PartnerPage.tsx — страница партнёрской программы

import { useEffect, useState } from 'react'
import './Partner.css'

type Stats = {
  code: string
  link: string
  l1: { clients: number; paid: number; earned_kopecks: number; percent: number }
  l2: { clients: number; paid: number; earned_kopecks: number; percent: number }
  earned_kopecks: number
  balance_kopecks: number
  paid_kopecks: number
  min_payout_kopecks: number
  can_withdraw: boolean
  payouts: { id: number; amount: number; status: string; created_at: string }[]
}

type Props = {
  onNavigate: (path: string) => void
  isAuthenticated: boolean
}

const rub = (kop: number) => (kop / 100).toLocaleString('ru-RU', { maximumFractionDigits: 0 })

export function PartnerPage({ onNavigate, isAuthenticated }: Props) {
  const [data, setData] = useState<Stats | null>(null)
  const [err, setErr] = useState('')
  const [details, setDetails] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!isAuthenticated) return
    fetch('/api/partners/me')
      .then((r) => r.json())
      .then((d) => (d.detail ? setErr(d.detail) : setData(d)))
      .catch(() => setErr('Не удалось загрузить данные'))
  }, [isAuthenticated])

  const copy = async () => {
    if (!data) return
    try {
      await navigator.clipboard.writeText(data.link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  const withdraw = async () => {
    setBusy(true)
    setMsg('')
    try {
      const r = await fetch('/api/partners/payout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ details }),
      })
      const d = await r.json()
      if (d.ok) {
        setMsg(`Заявка на ${d.amount} ₽ создана — выплатим в течение 3 дней`)
        setData(null)
        const r2 = await fetch('/api/partners/me')
        setData(await r2.json())
      } else {
        setMsg(d.detail || 'Не удалось создать заявку')
      }
    } catch {
      setMsg('Ошибка сети')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="partner-page">
      <header className="partner-header">
        <button className="partner-logo" onClick={() => onNavigate('/')}>
          <span className="partner-logo-mark">A</span>
          <span><b>Ассистент</b></span>
        </button>
        <nav className="partner-nav">
          <button onClick={() => onNavigate('/')}>Главная</button>
          <button onClick={() => onNavigate('/blog')}>Блог</button>
          <button className="active">Партнёрам</button>
          <button
            className="partner-btn partner-btn-primary"
            onClick={() => onNavigate(isAuthenticated ? '/' : '/login')}
          >
            {isAuthenticated ? 'К чату' : 'Войти'}
          </button>
        </nav>
      </header>

      <main className="partner-container">
        <section className="partner-hero">
          <h1>Партнёрская программа</h1>
          <p className="partner-lead">
            Приводите клиентов на Ассистент и получайте{' '}
            <b>20% от их подписки</b> каждый месяц. Плюс <b>10%</b> —
            с клиентов, которых привели ваши партнёры.
          </p>
        </section>

        {/* Условия */}
        <section className="partner-tiers">
          <div className="partner-tier">
            <div className="partner-tier-badge">Уровень 1</div>
            <div className="partner-tier-percent">20%</div>
            <div className="partner-tier-sum">100 ₽ с подписки</div>
            <p>За каждого клиента, который пришёл по вашей ссылке
              и оплатил подписку.</p>
          </div>
          <div className="partner-tier">
            <div className="partner-tier-badge">Уровень 2</div>
            <div className="partner-tier-percent">10%</div>
            <div className="partner-tier-sum">50 ₽ с подписки</div>
            <p>За каждого клиента, которого привёл ваш партнёр.
              Приходит к вам, даже если вы с ним не знакомы.</p>
          </div>
        </section>

        {/* Что важно */}
        <section className="partner-notes">
          <h2>Как это работает</h2>
          <ol>
            <li>Получите ссылку — она создаётся автоматически.</li>
            <li>Делитесь ссылкой: в соцсетях, блоге, друзьям.</li>
            <li>Человек регистрируется и оплачивает подписку.</li>
            <li>Вы получаете 20% с каждого его платежа.</li>
            <li>Выплаты — раз в месяц, от 1 000 ₽.</li>
          </ol>
          <p className="partner-legal">
            Участие бесплатное. Взносов нет. Выплаты идут только
            с реальных оплаченных подписок. Если клиент не платит —
            начислений нет.
          </p>
        </section>

        {/* Кабинет */}
        {!isAuthenticated ? (
          <section className="partner-cta">
            <h2>Получите свою ссылку</h2>
            <p>Войдите в аккаунт — партнёрская ссылка создастся сразу.</p>
            <button
              className="partner-btn partner-btn-primary partner-btn-lg"
              onClick={() => onNavigate('/login')}
            >
              Войти и получить ссылку
            </button>
          </section>
        ) : err ? (
          <section className="partner-cta">
            <p className="partner-error">{err}</p>
          </section>
        ) : !data ? (
          <section className="partner-cta">
            <p>Загружаем данные…</p>
          </section>
        ) : (
          <section className="partner-dashboard">
            <h2>Ваш кабинет</h2>

            <div className="partner-link-box">
              <label>Ваша ссылка</label>
              <div className="partner-link-row">
                <input value={data.link} readOnly />
                <button className="partner-btn" onClick={copy}>
                  {copied ? 'Скопировано' : 'Копировать'}
                </button>
              </div>
            </div>

            <div className="partner-cards">
              <div className="partner-card">
                <div className="partner-card-label">Заработано</div>
                <div className="partner-card-value">{rub(data.earned_kopecks)} ₽</div>
              </div>
              <div className="partner-card">
                <div className="partner-card-label">К выводу</div>
                <div className="partner-card-value">{rub(data.balance_kopecks)} ₽</div>
              </div>
              <div className="partner-card">
                <div className="partner-card-label">Выплачено</div>
                <div className="partner-card-value">{rub(data.paid_kopecks)} ₽</div>
              </div>
              <div className="partner-card">
                <div className="partner-card-label">Клиентов L1 / L2</div>
                <div className="partner-card-value">
                  {data.l1.clients} / {data.l2.clients}
                </div>
              </div>
            </div>

            <div className="partner-tables">
              <div>
                <h3>Уровень 1 — {data.l1.percent}%</h3>
                <p>Клиентов: {data.l1.clients} · оплат: {data.l1.paid}<br />
                  Начислено: {rub(data.l1.earned_kopecks)} ₽</p>
              </div>
              <div>
                <h3>Уровень 2 — {data.l2.percent}%</h3>
                <p>Клиентов: {data.l2.clients} · оплат: {data.l2.paid}<br />
                  Начислено: {rub(data.l2.earned_kopecks)} ₽</p>
              </div>
            </div>

            <div className="partner-withdraw">
              <h3>Вывести деньги</h3>
              {data.can_withdraw ? (
                <>
                  <p>Доступно {rub(data.balance_kopecks)} ₽. Укажите карту или
                    телефон для СБП.</p>
                  <div className="partner-link-row">
                    <input
                      value={details}
                      onChange={(e) => setDetails(e.target.value)}
                      placeholder="Карта 2200... или +7 900..."
                    />
                    <button
                      className="partner-btn partner-btn-primary"
                      onClick={withdraw}
                      disabled={busy || details.trim().length < 5}
                    >
                      {busy ? 'Отправляем…' : 'Запросить выплату'}
                    </button>
                  </div>
                </>
              ) : (
                <p className="partner-muted">
                  Минимум для вывода — {rub(data.min_payout_kopecks)} ₽.
                  У вас пока {rub(data.balance_kopecks)} ₽.
                </p>
              )}
              {msg && <p className="partner-msg">{msg}</p>}
            </div>

            {data.payouts.length > 0 && (
              <div className="partner-history">
                <h3>История выплат</h3>
                <table>
                  <thead>
                    <tr><th>Дата</th><th>Сумма</th><th>Статус</th></tr>
                  </thead>
                  <tbody>
                    {data.payouts.map((p) => (
                      <tr key={p.id}>
                        <td>{p.created_at}</td>
                        <td>{p.amount} ₽</td>
                        <td>
                          {p.status === 'done' ? 'Выплачено'
                            : p.status === 'rejected' ? 'Отклонено'
                            : 'В обработке'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="partner-footer">
        <div className="partner-container">
          © 2026 Ассистент ·{' '}
          <button className="partner-link" onClick={() => onNavigate('/policy')}>Политика</button> ·{' '}
          <button className="partner-link" onClick={() => onNavigate('/rules')}>Правила</button>
        </div>
      </footer>
    </div>
  )
}
