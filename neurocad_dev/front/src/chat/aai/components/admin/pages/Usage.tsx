// src/components/admin/pages/Usage.tsx — расходы на токены и выручка по клиентам
//
// Главный ответ на вопрос «выгодно ли продавать Pro за 500 ₽»:
// сколько реально уходит на каждого клиента и сколько остаётся.

import { useEffect, useState } from 'react'
import styles from '../ui/ui.module.css'
import { api } from '../api.js'
import { IconRefresh, IconWallet, IconSpark } from '../ui/icons.js'

type Row = {
  user_id: number
  email: string
  plan: 'pro' | 'free'
  pro_until: string | null
  requests: number
  tokens_in: number
  tokens_out: number
  tokens_total: number
  cost_rub: number
  revenue_rub: number
  margin_rub: number
  cost_share_pct: number | null
}

type Summary = {
  days: number
  period_from: string
  users: Row[]
  totals: {
    users_active: number
    users_pro: number
    requests: number
    tokens_total: number
    cost_rub: number
    revenue_rub: number
    margin_rub: number
    avg_cost_per_pro_rub: number
    avg_tokens_per_request: number
  }
  prices: { input_usd_per_1m: number; output_usd_per_1m: number; usd_to_rub: number }
}

const fmtRub = (n: number) => {
  if (n === 0) return '0 ₽'
  if (Math.abs(n) < 1) return `${n.toFixed(4).replace('.', ',')} ₽`
  return `${n.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₽`
}

const fmtNum = (n: number) => n.toLocaleString('ru-RU')

export function Usage() {
  const [data, setData] = useState<Summary | null>(null)
  const [days, setDays] = useState(30)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')

  const load = () => {
    setLoading(true)
    setErr('')
    api.get<Summary>(`/api/admin/usage/summary?days=${days}`)
      .then(setData)
      .catch(e => setErr(e.message || 'Не удалось загрузить отчёт'))
      .finally(() => setLoading(false))
  }
  useEffect(load, [days])

  const t = data?.totals
  const marginPct = t && t.revenue_rub > 0
    ? Math.round((t.margin_rub / t.revenue_rub) * 100)
    : null

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.pageTitle}>Расходы и выручка</h1>
          <p className={styles.pageSub}>
            Сколько токенов тратит каждый клиент и что остаётся у вас
          </p>
        </div>
        <div className="aai-row" style={{ gap: 8 }}>
          <div className={styles.segmented}>
            {[7, 30, 90].map(d => (
              <button
                key={d}
                className={`${styles.segBtn} ${days === d ? styles.segActive : ''}`}
                onClick={() => setDays(d)}
              >
                {d} дн.
              </button>
            ))}
          </div>
          <button className="aai-btn aai-btn-ghost" onClick={load}>
            <IconRefresh size={16} /> Обновить
          </button>
        </div>
      </div>

      {err ? <div className="aai-badge aai-badge-danger">{err}</div> : null}

      {loading && !data ? (
        <div className="aai-skeleton" style={{ height: 220 }} />
      ) : data && t ? (
        <>
          {/* Ключевые цифры */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 12 }}>
            <Stat
              label="Выручка"
              value={fmtRub(t.revenue_rub)}
              hint={`${t.users_pro} Pro-клиентов`}
            />
            <Stat
              label="Стоимость токенов"
              value={fmtRub(t.cost_rub)}
              hint={`${fmtNum(t.tokens_total)} токенов`}
              accent={false}
            />
            <Stat
              label="Остаётся"
              value={fmtRub(t.margin_rub)}
              hint={marginPct !== null ? `${marginPct}% от выручки` : 'нет Pro-клиентов'}
              accent
            />
            <Stat
              label="Средний расход на Pro"
              value={fmtRub(t.avg_cost_per_pro_rub)}
              hint="за выбранный период"
            />
          </div>

          {/* Вердикт по тарифу */}
          <div className={styles.panel} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
            <IconSpark size={18} />
            <div className="aai-small" style={{ lineHeight: 1.6 }}>
              {t.users_pro === 0 ? (
                <>Пока нет данных по Pro-клиентам за период. Как только они начнут платить,
                здесь появится вывод по экономике тарифа.</>
              ) : t.avg_cost_per_pro_rub < 100 ? (
                <>
                  <b>Тариф выгоден.</b> В среднем на Pro-клиента уходит {fmtRub(t.avg_cost_per_pro_rub)}
                  {' '}при цене 500 ₽ — расход составляет{' '}
                  {Math.round((t.avg_cost_per_pro_rub / 500) * 100)}% выручки.
                  Запас есть даже при активном использовании.
                </>
              ) : t.avg_cost_per_pro_rub < 250 ? (
                <>
                  <b>Тариф пока выгоден, но запас тает.</b> Средний расход {fmtRub(t.avg_cost_per_pro_rub)}
                  {' '}на клиента — это {Math.round((t.avg_cost_per_pro_rub / 500) * 100)}% выручки.
                  Стоит следить за самыми активными клиентами в таблице ниже.
                </>
              ) : (
                <>
                  <b>Внимание: тариф теряет маржу.</b> Средний расход {fmtRub(t.avg_cost_per_pro_rub)}
                  {' '}на клиента — это {Math.round((t.avg_cost_per_pro_rub / 500) * 100)}% выручки.
                  Проверьте самых активных клиентов: возможно, нужен лимит или более дорогой тариф.
                </>
              )}
            </div>
          </div>

          {/* Таблица по клиентам */}
          <div className={styles.panel}>
            {data.users.length === 0 ? (
              <div className="aai-empty">За период нет запросов</div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Клиент</th>
                      <th>Тариф</th>
                      <th className={styles.numeric}>Запросов</th>
                      <th className={styles.numeric}>Токены</th>
                      <th className={styles.numeric}>Из них выход</th>
                      <th className={styles.numeric}>Расход</th>
                      <th className={styles.numeric}>Выручка</th>
                      <th className={styles.numeric}>Доля расхода</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.users.map(u => (
                      <tr key={u.user_id}>
                        <td style={{ fontWeight: 550 }}>{u.email}</td>
                        <td>
                          <span className={`aai-badge ${u.plan === 'pro' ? 'aai-badge-pro' : 'aai-badge-free'}`}>
                            {u.plan === 'pro' ? 'PRO' : 'FREE'}
                          </span>
                        </td>
                        <td className={styles.numeric}>{fmtNum(u.requests)}</td>
                        <td className={styles.numeric}>{fmtNum(u.tokens_total)}</td>
                        <td className={`${styles.numeric} aai-muted`}>{fmtNum(u.tokens_out)}</td>
                        <td className={styles.numeric}><b>{fmtRub(u.cost_rub)}</b></td>
                        <td className={styles.numeric}>{u.revenue_rub ? fmtRub(u.revenue_rub) : '—'}</td>
                        <td className={styles.numeric}>
                          {u.cost_share_pct !== null ? (
                            <span
                              className={`aai-badge ${
                                u.cost_share_pct < 20
                                  ? 'aai-badge-pro'
                                  : u.cost_share_pct < 50
                                    ? 'aai-badge-warn'
                                    : 'aai-badge-danger'
                              }`}
                            >
                              {u.cost_share_pct.toFixed(2)}%
                            </span>
                          ) : (
                            <span className="aai-muted">бесплатно</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className={styles.panel} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <IconWallet size={16} />
            <span className="aai-small aai-muted">
              Цены: вход ${data.prices.input_usd_per_1m} / 1 млн, выход ${data.prices.output_usd_per_1m} / 1 млн,
              курс {data.prices.usd_to_rub} ₽. Обновляются автоматически раз в день.
              Период с {data.period_from}.
            </span>
          </div>
        </>
      ) : null}
    </div>
  )
}

function Stat({ label, value, hint, accent = false }: { label: string; value: string; hint?: string; accent?: boolean }) {
  return (
    <div className={styles.panel} style={{ gap: 4 }}>
      <div className="aai-small aai-muted">{label}</div>
      <div
        style={{
          fontSize: 24,
          fontWeight: 750,
          letterSpacing: '-0.5px',
          color: accent ? 'var(--aai-green)' : 'var(--aai-text)',
        }}
      >
        {value}
      </div>
      {hint ? <div className="aai-small" style={{ color: 'var(--aai-text-3)' }}>{hint}</div> : null}
    </div>
  )
}
