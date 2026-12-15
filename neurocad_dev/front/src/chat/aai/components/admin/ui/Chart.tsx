// src/components/admin/ui/Chart.tsx — графики на SVG, без внешних зависимостей.

type SeriesPoint = { date: string; views: number; uniques: number; registrations?: number }

type LineChartProps = {
  data: SeriesPoint[]
  height?: number
  showRegistrations?: boolean
}

/** Плавный SVGD-график: площадь + линия для просмотров, пунктир для уникальных. */
export function LineChart({ data, height = 220, showRegistrations = false }: LineChartProps) {
  const pad = { top: 12, right: 34, bottom: 26, left: 8 }
  const w = 800
  const h = height
  const iw = w - pad.left - pad.right
  const ih = h - pad.top - pad.bottom

  if (data.length === 0) {
    return <div className="aai-empty">Нет данных за период</div>
  }

  const maxV = Math.max(1, ...data.map(d => d.views), ...data.map(d => d.uniques))
  const step = data.length > 1 ? iw / (data.length - 1) : iw
  const x = (i: number) => pad.left + i * step
  const y = (v: number) => pad.top + ih - (v / maxV) * ih

  const line = (key: 'views' | 'uniques') =>
    data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ')

  const area = `${line('views')} L${x(data.length - 1).toFixed(1)},${pad.top + ih} L${pad.left},${pad.top + ih} Z`

  // подписи по оси X — не больше 7 штук
  const labelEvery = Math.max(1, Math.ceil(data.length / 7))
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map(r => ({
    y: pad.top + ih - r * ih,
    v: Math.round(maxV * r),
  }))

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="chart-svg" role="img">
        <defs>
          <linearGradient id="aai-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--aai-accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--aai-accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {gridLines.map((g, i) => (
          <g key={i}>
            <line x1={pad.left} x2={w - pad.right} y1={g.y} y2={g.y} stroke="var(--aai-border)" strokeWidth="1" strokeDasharray={i === 0 ? '' : '3 4'} />
            <text x={w - pad.right} y={g.y - 4} textAnchor="end" fontSize="10" fill="var(--aai-text-3)">{g.v}</text>
          </g>
        ))}
        <path d={area} fill="url(#aai-area)" />
        <path d={line('views')} fill="none" stroke="var(--aai-accent)" strokeWidth="2.2" strokeLinejoin="round" />
        <path d={line('uniques')} fill="none" stroke="var(--aai-text-3)" strokeWidth="1.6" strokeDasharray="4 4" />
        {data.map((d, i) =>
          i % labelEvery === 0 ? (
            <text key={d.date} x={x(i)} y={h - 8} textAnchor="middle" fontSize="10" fill="var(--aai-text-3)">
              {d.date.slice(5)}
            </text>
          ) : null,
        )}
        {data.map((d, i) => (
          <circle key={`p${i}`} cx={x(i)} cy={y(d.views)} r="6" fill="transparent">
            <title>{`${d.date}: ${d.views} просмотров, ${d.uniques} уник.`}</title>
          </circle>
        ))}
      </svg>
      <div className="chart-legend">
        <span><i style={{ background: 'var(--aai-accent)' }} /> Просмотры</span>
        <span><i className="dashed" /> Уникальные</span>
        {showRegistrations ? <span><i style={{ background: 'var(--aai-green)' }} /> Регистрации</span> : null}
      </div>
    </div>
  )
}

type BarRow = { name: string; views: number; share?: number; uniques?: number }

export function BarList({ rows, accent = 'var(--aai-accent)', maxRows = 8 }: { rows: BarRow[]; accent?: string; maxRows?: number }) {
  if (!rows.length) return <div className="aai-empty">Нет данных</div>
  const max = Math.max(1, ...rows.map(r => r.views))
  return (
    <div className="barlist">
      {rows.slice(0, maxRows).map(r => (
        <div key={r.name} className="barlist-row">
          <div className="barlist-label" title={r.name}>{r.name}</div>
          <div className="barlist-track">
            <div className="barlist-fill" style={{ width: `${(r.views / max) * 100}%`, background: accent }} />
          </div>
          <div className="barlist-value">{r.views}{r.share !== undefined ? <span className="aai-muted"> · {r.share}%</span> : null}</div>
        </div>
      ))}
    </div>
  )
}

/** Донат-диаграмма для устройств */
export function Donut({ items, size = 150 }: { items: { name: string; views: number }[]; size?: number }) {
  const total = items.reduce((s, i) => s + i.views, 0) || 1
  const colors = ['var(--aai-accent)', 'var(--aai-green)', 'var(--aai-amber)', 'var(--aai-purple)', 'var(--aai-text-3)']
  let acc = 0
  const r = 54
  const c = 2 * Math.PI * r
  return (
    <div className="donut-wrap">
      <svg width={size} height={size} viewBox="0 0 140 140">
        <circle cx="70" cy="70" r={r} fill="none" stroke="var(--aai-bg-soft)" strokeWidth="16" />
        {items.map((it, i) => {
          const frac = it.views / total
          const dash = frac * c
          const offset = acc * c
          acc += frac
          return (
            <circle
              key={it.name}
              cx="70" cy="70" r={r} fill="none"
              stroke={colors[i % colors.length]}
              strokeWidth="16"
              strokeDasharray={`${dash} ${c - dash}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 70 70)"
              strokeLinecap="butt"
            />
          )
        })}
        <text x="70" y="66" textAnchor="middle" fontSize="20" fontWeight="700" fill="var(--aai-text)">{total.toLocaleString('ru-RU')}</text>
        <text x="70" y="84" textAnchor="middle" fontSize="10" fill="var(--aai-text-3)">всего</text>
      </svg>
      <div className="donut-legend">
        {items.map((it, i) => (
          <div key={it.name} className="donut-legend-row">
            <i style={{ background: colors[i % colors.length] }} />
            <span className="aai-grow">{labelDevice(it.name)}</span>
            <b>{Math.round((it.views / total) * 100)}%</b>
          </div>
        ))}
      </div>
    </div>
  )
}

export const labelDevice = (name: string) =>
  ({ desktop: 'Компьютеры', mobile: 'Смартфоны', tablet: 'Планшеты', bot: 'Боты' })[name] || name || '—'

/** Воронка */
export function Funnel({ steps }: { steps: { label: string; value: number; rate: number }[] }) {
  if (!steps.length) return null
  const max = Math.max(1, ...steps.map(s => s.value))
  return (
    <div className="funnel">
      {steps.map(s => (
        <div key={s.label} className="funnel-row">
          <div className="funnel-label">{s.label}</div>
          <div className="funnel-bar-wrap">
            <div className="funnel-bar" style={{ width: `${Math.max(4, (s.value / max) * 100)}%` }}>
              {s.value.toLocaleString('ru-RU')}
            </div>
          </div>
          <div className="funnel-rate">{s.rate}%</div>
        </div>
      ))}
    </div>
  )
}
