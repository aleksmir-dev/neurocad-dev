// src/components/admin/pages/Clients.tsx — CRM клиентов

import { useEffect, useState, useCallback } from 'react'
import styles from '../ui/ui.module.css'
import { api, fmtNum, type Client, type ClientsResponse } from '../api.js'
import { IconSearch, IconMail, IconRefresh, IconChevron } from '../ui/icons.js'
import { ClientDetail } from './ClientDetail.js'

const PLAN_FILTERS = [
  { key: '', label: 'Все' },
  { key: 'pro', label: 'Pro' },
  { key: 'free', label: 'Free' },
  { key: 'unverified', label: 'Не подтв.' },
  { key: 'blocked', label: 'Блок' },
]

export function Clients() {
  const [data, setData] = useState<ClientsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [plan, setPlan] = useState('')
  const [selected, setSelected] = useState<Client | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (query) params.set('q', query)
      if (plan) params.set('status', plan)
      if (plan === 'pro' || plan === 'free') { params.delete('status'); params.set('plan', plan) }
      const res = await api.get<ClientsResponse>(`/api/admin/crm/clients?${params}`)
      setData(res)
    } catch (e: any) {
      setError(e.message || 'Ошибка загрузки')
    } finally {
      setLoading(false)
    }
  }, [query, plan])

  useEffect(() => { load() }, [load])

  // дебаунс поиска
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.pageTitle}>Клиенты</h1>
          <p className={styles.pageSub}>Все пользователи сервиса, их тарифы и активность</p>
        </div>
        <button className="aai-btn aai-btn-ghost" onClick={() => load()}>
          <IconRefresh size={16} /> Обновить
        </button>
      </div>

      {data ? (
        <div className={styles.kpiGrid}>
          <StatBox label="Всего" value={data.stats.all} />
          <StatBox label="Pro" value={data.stats.pro} accent="var(--aai-green)" />
          <StatBox label="Free" value={data.stats.free} />
          <StatBox label="Не подтвердили" value={data.stats.unverified} accent="var(--aai-amber)" />
          <StatBox label="Заблокированы" value={data.stats.blocked} accent="var(--aai-red)" />
        </div>
      ) : null}

      <div className={styles.panel}>
        <div className={styles.toolbar}>
          <div className={styles.searchBox}>
            <IconSearch size={17} className={styles.searchIcon} />
            <input
              className="aai-input"
              placeholder="Поиск по email или заметке…"
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </div>
          <div className={styles.chips}>
            {PLAN_FILTERS.map(f => (
              <button
                key={f.key}
                className={`${styles.chip} ${plan === f.key ? styles.chipActive : ''}`}
                onClick={() => setPlan(f.key)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {error ? <div className="aai-badge aai-badge-danger">{error}</div> : null}

        {loading && !data ? (
          <div className="aai-skeleton" style={{ height: 220 }} />
        ) : data && data.items.length === 0 ? (
          <div className="aai-empty">Никого не найдено</div>
        ) : (
          <>
            {/* Десктоп: таблица */}
            <div className={`${styles.tableWrap} ${styles.tableDesktop}`} style={{ width: '100%' }}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Тариф</th>
                    <th>Активность</th>
                    <th className={styles.numeric}>Сообщений</th>
                    <th className={styles.numeric}>Чатов</th>
                    <th>Источник</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data?.items.map(c => (
                    <tr key={c.id} onClick={() => setSelected(c)} style={{ cursor: 'pointer' }}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <MailDot active={c.is_active} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 550, display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span className="aai-truncate" style={{ maxWidth: 220 }}>{c.email}</span>
                              {c.is_superuser ? <span className="aai-badge aai-badge-purple">админ</span> : null}
                              {!c.is_verified ? <span className="aai-badge aai-badge-warn">не подтв.</span> : null}
                            </div>
                            <div className="aai-small aai-muted">с {c.created_at || '—'}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        {c.plan === 'pro'
                          ? <span className="aai-badge aai-badge-pro">Pro · {c.pro_days_left} дн.</span>
                          : <span className="aai-badge aai-badge-free">Free</span>}
                      </td>
                      <td>
                        <div className="aai-small">{c.last_login_at || 'не входил'}</div>
                      </td>
                      <td className={styles.numeric}>{c.messages ?? 0}</td>
                      <td className={styles.numeric}>{c.chats}</td>
                      <td><span className="aai-small aai-muted">{c.source_display}</span></td>
                      <td><IconChevron size={16} className="aai-muted" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Мобильные: карточки */}
            <div className={styles.cardList}>
              {data?.items.map(c => (
                <button key={c.id} className={styles.clientCard} onClick={() => setSelected(c)}>
                  <div className={styles.clientCardTop}>
                    <MailDot active={c.is_active} />
                    <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                      <div className={styles.clientEmail}>{c.email}</div>
                      <div className="aai-small aai-muted">
                        с {c.created_at || '—'} · {c.source_display}
                      </div>
                    </div>
                    <IconChevron size={16} className="aai-muted" />
                  </div>
                  <div className={styles.clientCardMeta}>
                    {c.plan === 'pro'
                      ? <span className="aai-badge aai-badge-pro">Pro · {c.pro_days_left} дн.</span>
                      : <span className="aai-badge aai-badge-free">Free</span>}
                    {!c.is_verified ? <span className="aai-badge aai-badge-warn">не подтв.</span> : null}
                    {!c.is_active ? <span className="aai-badge aai-badge-danger">заблокирован</span> : null}
                    <span className={styles.clientCardStat}>{c.chats} чатов</span>
                    <span className={styles.clientCardStat}>{c.messages ?? 0} сообщ.</span>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {selected ? (
        <ClientDetail clientId={selected.id} onClose={() => setSelected(null)} onChanged={load} />
      ) : null}
    </div>
  )
}

function StatBox({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <div className={styles.kpi}>
      <div className={styles.kpiLabel}>{label}</div>
      <div className={styles.kpiValue} style={{ fontSize: 23, color: accent }}>{fmtNum(value)}</div>
    </div>
  )
}

function MailDot({ active }: { active: boolean }) {
  return (
    <span
      style={{
        width: 30, height: 30, borderRadius: 9, display: 'grid', placeItems: 'center', flexShrink: 0,
        background: active ? 'var(--aai-accent-soft)' : 'var(--aai-bg-soft)',
        color: active ? 'var(--aai-accent)' : 'var(--aai-text-3)',
      }}
    >
      <IconMail size={16} />
    </span>
  )
}
