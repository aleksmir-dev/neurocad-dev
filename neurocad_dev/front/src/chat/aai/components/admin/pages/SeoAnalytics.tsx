// src/components/admin/pages/SeoAnalytics.tsx — трафик, источники, SEO

import { useEffect, useState } from 'react'
import styles from '../ui/ui.module.css'
import {
  api, fmtNum, type TimeseriesPoint, type SourceRow, type PageRow, type TechData,
  type GeoData, type LandingRow,
} from '../api.js'
import { LineChart, BarList, Donut, labelDevice } from '../ui/Chart.js'
import { IconGlobe, IconDevice, IconLink, IconEye } from '../ui/icons.js'
import { sourceLabel } from './Dashboard.js'

const RANGES = [7, 30, 90]

type Live = { visitors: number; events: { path: string; source: string; city: string; device: string; ts: number }[] }

export function SeoAnalytics() {
  const [days, setDays] = useState(30)
  const [series, setSeries] = useState<TimeseriesPoint[]>([])
  const [sources, setSources] = useState<SourceRow[]>([])
  const [pages, setPages] = useState<PageRow[]>([])
  const [tech, setTech] = useState<TechData | null>(null)
  const [geo, setGeo] = useState<GeoData | null>(null)
  const [landing, setLanding] = useState<LandingRow[]>([])
  const [live, setLive] = useState<Live | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([
      api.get<TimeseriesPoint[]>(`/api/admin/analytics/timeseries?days=${days}`),
      api.get<SourceRow[]>(`/api/admin/analytics/sources?days=${days}`),
      api.get<PageRow[]>(`/api/admin/analytics/pages?days=${days}`),
      api.get<TechData>(`/api/admin/analytics/tech?days=${days}`),
      api.get<GeoData>(`/api/admin/analytics/geo?days=${days}`),
      api.get<LandingRow[]>(`/api/admin/analytics/landing?days=${days}`),
      api.get<Live>('/api/admin/analytics/live'),
    ]).then(([s, src, p, t, g, l, lv]) => {
      if (cancelled) return
      setSeries(s); setSources(src); setPages(p); setTech(t); setGeo(g); setLanding(l); setLive(lv)
    }).finally(() => !cancelled && setLoading(false))
    return () => { cancelled = true }
  }, [days])

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.pageTitle}>Трафик и SEO</h1>
          <p className={styles.pageSub}>Кто и откуда приходит на сайт</p>
        </div>
        <div className={styles.segmented}>
          {RANGES.map(r => (
            <button key={r} className={`${styles.segBtn} ${days === r ? styles.segActive : ''}`} onClick={() => setDays(r)}>
              {r} дней
            </button>
          ))}
        </div>
      </div>

      {live ? (
        <div className={styles.panel} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <span className="aai-badge aai-badge-pro"><span className={styles.dot} style={{ background: 'var(--aai-green)' }} /> Онлайн</span>
          <b style={{ fontSize: 20 }}>{live.visitors}</b>
          <span className="aai-muted aai-small">посетителей за последний час</span>
        </div>
      ) : null}

      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Динамика</h2>
          <span className={styles.panelHint}>просмотры и уникальные</span>
        </div>
        {loading ? <div className="aai-skeleton" style={{ height: 220 }} /> : <LineChart data={series} height={240} />}
      </div>

      <div className={styles.grid2}>
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}>Популярные страницы</h2>
            <span className={styles.panelHint}><IconEye size={13} /> просмотры</span>
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>Страница</th><th className={styles.numeric}>Просмотры</th><th className={styles.numeric}>Уник.</th><th className={styles.numeric}>Время</th></tr>
              </thead>
              <tbody>
                {pages.map(p => (
                  <tr key={p.path}>
                    <td><span className="aai-mono">{p.path}</span></td>
                    <td className={styles.numeric}>{fmtNum(p.views)}</td>
                    <td className={styles.numeric}>{fmtNum(p.uniques)}</td>
                    <td className={styles.numeric}>{(p.avg_ms / 1000).toFixed(1)} с</td>
                  </tr>
                ))}
                {pages.length === 0 ? <tr><td colSpan={4} className="aai-empty">Нет данных</td></tr> : null}
              </tbody>
            </table>
          </div>
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}>Источники</h2>
            <span className={styles.panelHint}><IconLink size={13} /> откуда приходят</span>
          </div>
          <BarList rows={sources.map(s => ({ name: sourceLabel(s.source), views: s.views, share: s.share }))} maxRows={10} />
        </div>
      </div>

      <div className={styles.grid2r}>
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}>География</h2>
            <span className={styles.panelHint}><IconGlobe size={13} /> города</span>
          </div>
          <BarList rows={(geo?.cities || []).map(c => ({ name: c.name, views: c.views }))} accent="var(--aai-purple)" maxRows={8} />
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}>Устройства</h2>
            <span className={styles.panelHint}><IconDevice size={13} /> доля</span>
          </div>
          {tech ? <Donut items={tech.devices} /> : null}
          {tech ? (
            <div style={{ marginTop: 6 }}>
              <div className="aai-small aai-muted" style={{ marginBottom: 8 }}>Браузеры</div>
              <BarList rows={tech.browsers.map(b => ({ name: b.name, views: b.views }))} maxRows={5} />
            </div>
          ) : null}
        </div>
      </div>

      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Точки входа и конверсия</h2>
          <span className={styles.panelHint}>какие страницы приводят к регистрации</span>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr><th>Страница входа</th><th className={styles.numeric}>Визиты</th><th className={styles.numeric}>Регистрации</th><th className={styles.numeric}>Конверсия</th></tr>
            </thead>
            <tbody>
              {landing.map(l => (
                <tr key={l.landing}>
                  <td><span className="aai-mono">{l.landing}</span></td>
                  <td className={styles.numeric}>{fmtNum(l.sessions)}</td>
                  <td className={styles.numeric}>{fmtNum(l.registrations)}</td>
                  <td className={styles.numeric}>
                    <span className={`aai-badge ${l.conversion >= 5 ? 'aai-badge-pro' : l.conversion >= 2 ? 'aai-badge-warn' : 'aai-badge-free'}`}>{l.conversion}%</span>
                  </td>
                </tr>
              ))}
              {landing.length === 0 ? <tr><td colSpan={4} className="aai-empty">Пока нет данных о визитах</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>

      {live && live.events.length > 0 ? (
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}>Последние визиты</h2>
            <span className={styles.panelHint}>живая лента</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {live.events.slice(0, 12).map((e, i) => (
              <div key={i} className="aai-row aai-small" style={{ gap: 10 }}>
                <span className={styles.dot} style={{ background: 'var(--aai-green)' }} />
                <span className="aai-mono" style={{ minWidth: 140 }}>{e.path}</span>
                <span className="aai-muted">{sourceLabel(e.source)}</span>
                {e.city ? <span className="aai-muted">· {e.city}</span> : null}
                <span className="aai-muted" style={{ marginLeft: 'auto' }}>{labelDevice(e.device)}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
