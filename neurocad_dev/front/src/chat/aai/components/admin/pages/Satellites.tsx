import { useEffect, useState } from 'react'
import { api } from '../api.js'


type Site = {
  domain: string
  topic: string
  title?: string
  http: number
  articles: number
  visits: number
  pageviews?: number
  broken: number
  has_sitemap?: boolean
  checked_at: string | null
}

type Summary = {
  total: number
  ok: number
  visits: number
  articles: number
  broken: number
}

const s: Record<string, React.CSSProperties> = {
  wrap: { padding: 24 },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 },
  title: { fontSize: 22, fontWeight: 700, margin: 0 },
  btn: {
    padding: '10px 18px', borderRadius: 8, border: 'none', cursor: 'pointer',
    background: '#2563eb', color: '#fff', fontSize: 14, fontWeight: 600,
  },
  btnBusy: { opacity: 0.6, cursor: 'progress' },
  cards: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 12, marginBottom: 20 },
  card: { background: 'var(--bg-elev)', border: '1px solid var(--border)', borderRadius: 12, padding: '14px 16px' },
  cardLabel: { fontSize: 12, color: 'var(--text-soft)', marginBottom: 6 },
  cardValue: { fontSize: 24, fontWeight: 700 },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 14 },
  th: { textAlign: 'left', padding: '10px 8px', borderBottom: '1px solid var(--border)', color: 'var(--text-soft)', fontWeight: 600, fontSize: 12 },
  td: { padding: '10px 8px', borderBottom: '1px solid var(--border)' },
  ok: { color: '#16a34a', fontWeight: 600 },
  bad: { color: '#dc2626', fontWeight: 600 },
  warn: { color: '#d97706', fontWeight: 600 },
  muted: { color: 'var(--text-soft)', fontSize: 12 },
  scroll: { overflowX: 'auto' as const },
}

export function Satellites() {
  const [data, setData] = useState<{ sites: Site[]; summary: Summary } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const load = async () => {
    try {
      const r = await api.get<{ sites: Site[]; summary: Summary }>(
        '/api/admin/satellites',
      )
      setData(r)
    } catch (e) {
      setErr(String(e))
    }
  }

  const check = async () => {
    setBusy(true)
    setErr('')
    try {
      await api.post('/api/admin/satellites/check')
      await load()
    } catch (e) {
      setErr(String(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const sum = data?.summary
  const sites = data?.sites ?? []

  return (
    <div style={s.wrap}>
      <div style={s.head}>
        <h2 style={s.title}>Сайты-спутники</h2>
        <button
          style={{ ...s.btn, ...(busy ? s.btnBusy : null) }}
          onClick={check}
          disabled={busy}
        >
          {busy ? 'Проверяю…' : 'Проверить сейчас'}
        </button>
      </div>

      {err && <div style={{ ...s.bad, marginBottom: 12 }}>{err}</div>}

      {sum && (
        <div style={s.cards}>
          <div style={s.card}>
            <div style={s.cardLabel}>Всего сайтов</div>
            <div style={s.cardValue}>{sum.total}</div>
          </div>
          <div style={s.card}>
            <div style={s.cardLabel}>Отвечают</div>
            <div style={{ ...s.cardValue, ...s.ok }}>{sum.ok}</div>
          </div>
          <div style={s.card}>
            <div style={s.cardLabel}>Статей</div>
            <div style={s.cardValue}>{sum.articles}</div>
          </div>
          <div style={s.card}>
            <div style={s.cardLabel}>Визитов за 30 дней</div>
            <div style={s.cardValue}>{sum.visits}</div>
          </div>
          <div style={s.card}>
            <div style={s.cardLabel}>Битых ссылок</div>
            <div style={{ ...s.cardValue, ...(sum.broken > 0 ? s.bad : s.ok) }}>
              {sum.broken}
            </div>
          </div>
        </div>
      )}

      {sites.length === 0 ? (
        <div style={s.muted}>
          Данных пока нет — нажмите «Проверить сейчас».
        </div>
      ) : (
        <div style={s.scroll}>
          <table style={s.table}>
            <thead>
              <tr>
                <th style={s.th}>Домен</th>
                <th style={s.th}>Тема</th>
                <th style={s.th}>HTTP</th>
                <th style={s.th}>Статей</th>
                <th style={s.th}>Визитов</th>
                <th style={s.th}>Битых</th>
                <th style={s.th}>Проверено</th>
              </tr>
            </thead>
            <tbody>
              {sites.map((x) => (
                <tr key={x.domain}>
                  <td style={s.td}>
                    <a
                      href={`https://${x.domain}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: '#2563eb', textDecoration: 'none', fontWeight: 600 }}
                    >
                      {x.domain}
                    </a>
                  </td>
                  <td style={{ ...s.td, ...s.muted }}>{x.topic}</td>
                  <td style={s.td}>
                    <span style={x.http === 200 ? s.ok : s.bad}>
                      {x.http || '—'}
                    </span>
                  </td>
                  <td style={s.td}>{x.articles}</td>
                  <td style={s.td}>{x.visits}</td>
                  <td style={s.td}>
                    <span style={x.broken > 0 ? s.bad : s.ok}>
                      {x.broken > 0 ? x.broken : '0'}
                    </span>
                  </td>
                  <td style={{ ...s.td, ...s.muted }}>{x.checked_at ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
