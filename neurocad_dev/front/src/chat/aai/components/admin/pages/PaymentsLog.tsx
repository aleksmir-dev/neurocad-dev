// src/components/admin/pages/PaymentsLog.tsx — журнал платежей и чеков

import { useEffect, useState } from 'react'
import styles from '../ui/ui.module.css'
import { api, fmtNum } from '../api.js'
import { IconRefresh, IconCheck, IconWallet } from '../ui/icons.js'

type Payment = {
  id: number
  email: string
  provider: string
  amount: number
  status: string
  purpose: string
  is_test: boolean
  created_at: string
  paid_at: string | null
}

type Receipt = {
  id: number
  email: string
  amount: number
  status: string
  receipt_id: string
  error: string
  created_at: string
  sent_at: string | null
}

const PAYMENT_STATUS: Record<string, { label: string; cls: string }> = {
  paid: { label: 'Оплачен', cls: 'aai-badge-pro' },
  pending: { label: 'Ожидает', cls: 'aai-badge-warn' },
  failed: { label: 'Ошибка', cls: 'aai-badge-danger' },
  canceled: { label: 'Отменён', cls: 'aai-badge-free' },
  refunded: { label: 'Возврат', cls: 'aai-badge-purple' },
}

const RECEIPT_STATUS: Record<string, { label: string; cls: string }> = {
  sent: { label: 'Отправлен', cls: 'aai-badge-pro' },
  pending: { label: 'В очереди', cls: 'aai-badge-warn' },
  failed: { label: 'Ошибка', cls: 'aai-badge-danger' },
}

export function PaymentsLog() {
  const [tab, setTab] = useState<'payments' | 'receipts'>('payments')
  const [payments, setPayments] = useState<Payment[]>([])
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState<number | null>(null)

  const load = () => {
    setLoading(true)
    Promise.all([
      api.get<Payment[]>('/api/admin/integrations/payments'),
      api.get<Receipt[]>('/api/admin/integrations/receipts'),
    ])
      .then(([p, r]) => { setPayments(p); setReceipts(r) })
      .finally(() => setLoading(false))
  }
  useEffect(load, [])

  const confirmPayment = async (p: Payment) => {
    if (!window.confirm(`Подтвердить оплату ${p.amount} ₽ от ${p.email}? Pro будет продлён.`)) return
    setBusy(p.id)
    try {
      await api.post(`/api/payments/admin/${p.id}/confirm`)
      setMsg(`Оплата ${p.amount} ₽ подтверждена, Pro активирован`)
      load()
    } catch (e: any) {
      setMsg(e.message || 'Не удалось подтвердить')
    } finally {
      setBusy(null)
    }
  }

  const paidSum = payments.filter(p => p.status === 'paid').reduce((s, p) => s + p.amount, 0)
  const pendingCount = payments.filter(p => p.status === 'pending').length

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.pageTitle}>Платежи и чеки</h1>
          <p className={styles.pageSub}>
            Поступило {fmtNum(Math.round(paidSum))} ₽ · ожидают подтверждения: {pendingCount}
          </p>
        </div>
        <button className="aai-btn aai-btn-ghost" onClick={load}>
          <IconRefresh size={16} /> Обновить
        </button>
      </div>

      <div className={styles.chips}>
        <button
          className={`${styles.chip} ${tab === 'payments' ? styles.chipActive : ''}`}
          onClick={() => setTab('payments')}
        >
          Платежи {payments.length ? `(${payments.length})` : ''}
        </button>
        <button
          className={`${styles.chip} ${tab === 'receipts' ? styles.chipActive : ''}`}
          onClick={() => setTab('receipts')}
        >
          Чеки {receipts.length ? `(${receipts.length})` : ''}
        </button>
      </div>

      {msg ? <div className="aai-badge aai-badge-accent" style={{ alignSelf: 'flex-start' }}>{msg}</div> : null}

      <div className={styles.panel}>
        {loading ? (
          <div className="aai-skeleton" style={{ height: 180 }} />
        ) : tab === 'payments' ? (
          payments.length === 0 ? (
            <div className="aai-empty">Платежей пока не было</div>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Клиент</th>
                    <th>Способ</th>
                    <th className={styles.numeric}>Сумма</th>
                    <th>Статус</th>
                    <th>Дата</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {payments.map(p => {
                    const st = PAYMENT_STATUS[p.status] || { label: p.status, cls: 'aai-badge-free' }
                    return (
                      <tr key={p.id}>
                        <td>
                          <div style={{ fontWeight: 550 }}>{p.email}</div>
                          {p.is_test ? <span className="aai-small aai-muted">тестовый</span> : null}
                        </td>
                        <td className="aai-small">{p.provider}</td>
                        <td className={styles.numeric}><b>{fmtNum(p.amount)} ₽</b></td>
                        <td><span className={`aai-badge ${st.cls}`}>{st.label}</span></td>
                        <td className="aai-small aai-muted">{p.paid_at || p.created_at}</td>
                        <td>
                          {p.status === 'pending' ? (
                            <button
                              className="aai-btn aai-btn-soft aai-btn-sm"
                              disabled={busy === p.id}
                              onClick={() => confirmPayment(p)}
                            >
                              <IconCheck size={13} /> Подтвердить
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : receipts.length === 0 ? (
          <div className="aai-empty">Чеков пока нет</div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Клиент</th>
                  <th className={styles.numeric}>Сумма</th>
                  <th>Статус</th>
                  <th>Номер чека</th>
                  <th>Создан</th>
                </tr>
              </thead>
              <tbody>
                {receipts.map(r => {
                  const st = RECEIPT_STATUS[r.status] || { label: r.status, cls: 'aai-badge-free' }
                  return (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 550 }}>{r.email}</td>
                      <td className={styles.numeric}>{fmtNum(r.amount)} ₽</td>
                      <td><span className={`aai-badge ${st.cls}`}>{st.label}</span></td>
                      <td className="aai-small aai-muted">{r.receipt_id || '—'}</td>
                      <td className="aai-small aai-muted">{r.created_at}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={styles.panel} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <IconWallet size={18} />
        <span className="aai-grow aai-small aai-muted">
          Подтверждение вручную — для переводов и наличных. При оплате через ЮKassa или СБП
          Pro включится автоматически по уведомлению платёжной системы.
        </span>
      </div>
    </div>
  )
}
