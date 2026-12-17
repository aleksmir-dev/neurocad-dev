// src/components/admin/pages/Dashboard.tsx — главный экран админки

import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import styles from '../ui/ui.module.css'
import { api, fmtNum, growthLabel, type Summary, type TimeseriesPoint, type SourceRow, type TechData, type FunnelStep } from '../api.js'
import { LineChart, BarList, Donut, Funnel } from '../ui/Chart.js'
import { IconArrowUp, IconArrowDown, IconUsers, IconEye, IconSpark } from '../ui/icons.js'

type Props = { onNavigateTab: (tab: 'clients' | 'seo' | 'marketing' | 'articles') => void }

const RANGES = [
  { days: 7, label: '7 дней' },
  { days: 30, label: '30 дней' },
  { days: 90, label: '90 дней' },
]

export function Dashboard({ onNavigateTab }: Props) {
  const [days, setDays] = useState(30)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [series, setSeries] = useState<TimeseriesPoint[]>([])
  const [sources, setSources] = useState<SourceRow[]>([])
  const [tech, setTech] = useState<TechData | null>(null)
  const [funnel, setFunnel] = useState<FunnelStep[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    Promise.all([
      api.get<Summary>(`/api/analytics/summary?days=${days}`),
      api.get<TimeseriesPoint[]>(`/api/analytics/timeseries?days=${days}`),
      api.get<SourceRow[]>(`/api/analytics/sources?days=${days}`),
      api.get<TechData>(`/api/analytics/tech?days=${days}`),
      api.get<FunnelStep[]>(`/api/analytics/conversion?days=${days}`),
    ])
      .then(([s, t, src, te, fn]) => {
        if (cancelled) return
        setSummary(s)
        setSeries(t)
        setSources(src)
        setTech(te)
        setFunnel(fn)
      })
      .catch(e => !cancelled && setError(e.message || 'Ошибка загрузки'))
      .finally(() => !cancelled && setLoading(false))
    return () => { cancelled = true }
  }, [days])

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.pageTitle}>Дашборд</h1>
          <p className={styles.pageSub}>
            Ключевые показатели сервиса
            {summary ? ` · ${summary.range.from} — ${summary.range.to}` : ''}
          </p>
        </div>
        <div className={styles.segmented}>
          {RANGES.map(r => (
            <button
              key={r.days}
              className={`${styles.segBtn} ${days === r.days ? styles.segActive : ''}`}
              onClick={() => setDays(r.days)}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {error ? <div className="aai-badge aai-badge-danger">{error}</div> : null}

      {loading ? <SkeletonDashboard /> : summary ? (
        <>
          <div className={styles.kpiGrid}>
            <Kpi
              label="Просмотры"
              value={fmtNum(summary.views)}
              growth={summary.views_growth}
              icon={<IconEye size={15} />}
            />
            <Kpi
              label="Уникальные посетители"
              value={fmtNum(summary.uniques)}
              meta={`${fmtNum(Math.round(summary.uniques / Math.max(1, summary.range.days)))} в день`}
              icon={<IconUsers size={15} />}
            />
            <Kpi
              label="Гости в чате"
              value={fmtNum(summary.guests)}
              meta="попробовали без регистрации"
              icon={<IconUsers size={15} />}
            />
            <Kpi
              label="Регистрации"
              value={fmtNum(summary.registrations)}
              growth={summary.regs_growth}
              meta={`конверсия ${summary.reg_conversion}%`}
            />
            <Kpi
              label="Клиенты Pro"
              value={fmtNum(summary.users.pro)}
              meta={`${summary.users.pro_share}% от ${summary.users.total} клиентов`}
            />
          </div>

          <div className={styles.grid2}>
            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <h2 className={styles.panelTitle}>Трафик</h2>
                <span className={styles.panelHint}>просмотры и уникальные по дням</span>
              </div>
              <LineChart data={series} />
            </div>

            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <h2 className={styles.panelTitle}>Источники</h2>
                <span className={styles.panelHint}>доля визитов</span>
              </div>
              <BarList rows={sources.map(s => ({ name: sourceLabel(s.source), views: s.views, share: s.share }))} maxRows={6} />
            </div>
          </div>

          <div className={styles.grid2r}>
            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <h2 className={styles.panelTitle}>Воронка продаж</h2>
                <span className={styles.panelHint}>от визита до оплаты</span>
              </div>
              <Funnel steps={funnel} />
            </div>

            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <h2 className={styles.panelTitle}>Устройства</h2>
                <span className={styles.panelHint}>с каких устройств заходят</span>
              </div>
              {tech ? <Donut items={tech.devices} /> : null}
            </div>
          </div>

          <div className={styles.kpiGrid}>
            <MiniStat label="Всего клиентов" value={fmtNum(summary.users.total)} onClick={() => onNavigateTab('clients')} />
            <MiniStat label="Активны за 7 дней" value={fmtNum(summary.users.active_7d)} onClick={() => onNavigateTab('clients')} />
            <MiniStat label="Опубликовано статей" value={`${summary.content.published_posts} / 30`} onClick={() => onNavigateTab('articles')} />
            <MiniStat label="Ключей на продажу" value={fmtNum(summary.promos_left)} />
          </div>

          <div className={styles.panel} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <IconSpark size={18} />
            <div className="aai-grow">
              <b>Следующий шаг:</b>{' '}
              <span className="aai-muted" style={{ fontSize: 13.5 }}>
                {summary.registrations < 10
                  ? 'До первых 10 платящих — откройте план маркетинга и отметьте, что уже сделано.'
                  : 'Отличный старт! Смотрите, какие статьи и каналы дают регистрации, и масштабируйте их.'}
              </span>
            </div>
            <button className="aai-btn aai-btn-soft" onClick={() => onNavigateTab('marketing')}>К плану</button>
          </div>
        </>
      ) : null}
    </div>
  )
}

function Kpi({ label, value, growth, meta, icon }: { label: string; value: string; growth?: number | null; meta?: string; icon?: JSX.Element }) {
  return (
    <div className={styles.kpi}>
      <div className={styles.kpiLabel}>{icon}{label}</div>
      <div className={styles.kpiValue}>{value}</div>
      <div className={styles.kpiMeta}>
        {growth !== undefined && growth !== null ? (
          <span className={growth >= 0 ? styles.kpiUp : styles.kpiDown}>
            {growth >= 0 ? <IconArrowUp size={12} /> : <IconArrowDown size={12} />} {growthLabel(growth)}
          </span>
        ) : null}
        {meta ? <span>{meta}</span> : null}
      </div>
    </div>
  )
}

function MiniStat({ label, value, onClick }: { label: string; value: string; onClick?: () => void }) {
  return (
    <button className={styles.kpi} style={{ textAlign: 'left', cursor: onClick ? 'pointer' : 'default', fontFamily: 'inherit' }} onClick={onClick}>
      <div className={styles.kpiLabel}>{label}</div>
      <div className={styles.kpiValue} style={{ fontSize: 22 }}>{value}</div>
    </button>
  )
}

function SkeletonDashboard() {
  return (
    <>
      <div className={styles.kpiGrid}>
        {[0, 1, 2, 3].map(i => <div key={i} className="aai-skeleton" style={{ height: 104 }} />)}
      </div>
      <div className={styles.grid2}>
        <div className="aai-skeleton" style={{ height: 300 }} />
        <div className="aai-skeleton" style={{ height: 300 }} />
      </div>
    </>
  )
}

const SOURCE_LABELS: Record<string, string> = {
  direct: 'Прямые заходы',
  internal: 'Внутренние',
  yandex_direct: 'Яндекс.Директ',
  organic: 'Поиск',
  vk: 'ВКонтакте',
  telegram: 'Telegram',
  'Яндекс': 'Яндекс',
  'Google': 'Google',
}
export const sourceLabel = (s: string) => SOURCE_LABELS[s] || s || 'Прямые заходы'
