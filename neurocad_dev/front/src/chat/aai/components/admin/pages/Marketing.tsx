// src/components/admin/pages/Marketing.tsx — план маркетинга с контролем выполнения

import { useEffect, useState } from 'react'
import styles from '../ui/ui.module.css'
import marketingStyles from './Marketing.module.css'
import { api, fmtNum, CHANNELS, type MarketingPlan, type MarketingTask } from '../api.js'
import { IconCheck, IconChevron, IconPlus, IconTrash, IconEdit, IconArticle } from '../ui/icons.js'

const PRIORITY_LABEL = ['', 'Высокий', 'Средний', 'Низкий']

export function Marketing({ onOpenArticles }: { onOpenArticles: () => void }) {
  const [data, setData] = useState<MarketingPlan | null>(null)
  const [openPhase, setOpenPhase] = useState<string | null>(null)
  const [editing, setEditing] = useState<MarketingTask | null>(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')

  const load = () => {
    api.get<MarketingPlan>('/api/admin/marketing/plan')
      .then(d => { setData(d); if (!openPhase && d.phases[0]) setOpenPhase(d.phases[0].name) })
      .catch(e => setError(e.message))
  }
  useEffect(load, [])

  if (error) return <div className="aai-badge aai-badge-danger">{error}</div>
  if (!data) return <div className="aai-skeleton" style={{ height: 300 }} />

  const p = data.progress

  const toggle = async (task: MarketingTask) => {
    await api.patch(`/api/admin/marketing/tasks/${task.id}`, { done: !task.done })
    load()
  }

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.pageTitle}>Маркетинг</h1>
          <p className={styles.pageSub}>{data.plan.title}</p>
        </div>
        <button className="aai-btn aai-btn-ghost" onClick={() => setAdding(true)}>
          <IconPlus size={16} /> Своя задача
        </button>
      </div>

      {/* Цель и прогресс */}
      <div className={styles.panel}>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 320px', minWidth: 0 }}>
            <div className="aai-small aai-muted" style={{ marginBottom: 4 }}>Цель</div>
            <div style={{ fontWeight: 550, lineHeight: 1.5 }}>{data.plan.goal}</div>
          </div>
          <div style={{ flex: '0 0 240px', minWidth: 200 }}>
            <div className="aai-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <span className="aai-small aai-muted">Выполнено</span>
              <b>{p.done} из {p.total} · {p.percent}%</b>
            </div>
            <div className={styles.progressBar}><div className={styles.progressFill} style={{ width: `${p.percent}%` }} /></div>
            <div className="aai-small aai-muted" style={{ marginTop: 8 }}>
              Осталось ~{p.remaining_hours} ч работы
            </div>
          </div>
        </div>

        <div className={marketingStyles.chipsGrid}>
          <MetricChip label="Потрачено" value={`${fmtNum(p.spent)} ₽`} sub={`из ${fmtNum(data.plan.budget)} ₽`} />
          <MetricChip label="Лиды" value={fmtNum(p.leads)} sub={p.cost_per_lead ? `${fmtNum(p.cost_per_lead)} ₽ за лид` : 'отметьте задачи с результатом'} />
          <MetricChip label="Статьи" value={`${p.published_posts} / 30`} sub="SEO-контент" onClick={onOpenArticles} />
          <MetricChip label="Остаток бюджета" value={`${fmtNum(p.budget_left)} ₽`} sub={data.plan.starts_at + ' → ' + data.plan.ends_at} />
        </div>
      </div>

      {/* Фазы */}
      {data.phases.map(phase => {
        const phaseDone = phase.tasks.filter(t => t.done).length
        const isOpen = openPhase === phase.name
        return (
          <div key={phase.name} className={styles.panel} style={{ padding: 0, overflow: 'hidden' }}>
            <button
              onClick={() => setOpenPhase(isOpen ? null : phase.name)}
              style={{
                display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '16px 20px',
                background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
                color: 'inherit',
              }}
            >
              <span
                className={styles.dot}
                style={{ background: phaseDone === phase.tasks.length ? 'var(--aai-green)' : 'var(--aai-amber)' }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className={styles.panelTitle}>{phase.name}</div>
                <div className="aai-small aai-muted">{phaseDone} / {phase.tasks.length} выполнено</div>
              </div>
              <div style={{ width: 80 }} className={styles.progressBar}>
                <div className={styles.progressFill} style={{ width: `${(phaseDone / phase.tasks.length) * 100}%` }} />
              </div>
              <IconChevron size={18} />
            </button>

            {isOpen ? (
              <div style={{ padding: '0 20px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {phase.tasks.map(t => (
                  <div
                    key={t.id}
                    style={{
                      display: 'flex', gap: 12, padding: 14, borderRadius: 12,
                      border: '1px solid ' + (t.done ? 'var(--aai-border)' : 'var(--aai-accent-soft)'),
                      background: t.done ? 'var(--aai-bg-soft)' : 'var(--aai-bg-elev)',
                      opacity: t.done ? 0.72 : 1, transition: 'all 0.15s',
                    }}
                  >
                    <button
                      onClick={() => toggle(t)}
                      aria-label={t.done ? 'Снять отметку' : 'Отметить выполненной'}
                      style={{
                        width: 24, height: 24, borderRadius: 7, flexShrink: 0, cursor: 'pointer',
                        border: t.done ? 'none' : '2px solid var(--aai-border)', marginTop: 1,
                        background: t.done ? 'var(--aai-green)' : 'transparent',
                        color: '#fff', display: 'grid', placeItems: 'center',
                      }}
                    >
                      {t.done ? <IconCheck size={15} /> : null}
                    </button>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 600, fontSize: 14, textDecoration: t.done ? 'line-through' : 'none' }}>
                          {t.title}
                        </span>
                        <span className={`aai-badge ${CHANNELS[t.channel]?.badge || 'aai-badge-free'}`} style={{ fontSize: 10.5 }}>
                          {CHANNELS[t.channel]?.label || t.channel}
                        </span>
                        <span className="aai-small aai-muted">{PRIORITY_LABEL[t.priority]}</span>
                        <span className="aai-small aai-muted">· ~{t.est_minutes} мин</span>
                      </div>
                      {t.description ? (
                        <p className="aai-small aai-muted" style={{ margin: '6px 0 0', lineHeight: 1.55 }}>{t.description}</p>
                      ) : null}
                      {(t.done_at || t.metric_leads || t.metric_cost) ? (
                        <div className="aai-small" style={{ marginTop: 6, color: 'var(--aai-text-3)' }}>
                          {t.done_at ? `Выполнено ${t.done_at}` : ''}
                          {t.metric_leads ? ` · лидов: ${t.metric_leads}` : ''}
                          {t.metric_cost ? ` · потрачено: ${t.metric_cost} ₽` : ''}
                        </div>
                      ) : null}
                    </div>

                    <div style={{ display: 'flex', gap: 4, alignSelf: 'flex-start' }}>
                      <button className={styles.chip} style={{ padding: '5px 8px' }} onClick={() => setEditing(t)} title="Записать результат">
                        <IconEdit size={14} />
                      </button>
                      {t.source === 'manual' ? (
                        <button
                          className={styles.chip}
                          style={{ padding: '5px 8px' }}
                          onClick={async () => { await api.del(`/api/admin/marketing/tasks/${t.id}`); load() }}
                          title="Удалить"
                        >
                          <IconTrash size={14} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )
      })}

      <div className={styles.panel} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <IconArticle size={18} />
        <span className="aai-grow aai-small aai-muted">
          Статьи — главный долгосрочный канал. Сгенерируйте следующую в разделе «Статьи»: AI напишет черновик, вы — отредактируете.
        </span>
        <button className="aai-btn aai-btn-primary aai-btn-sm" onClick={onOpenArticles}>Перейти к статьям</button>
      </div>

      {editing ? <TaskEditor task={editing} onClose={() => setEditing(null)} onSaved={load} /> : null}
      {adding ? <NewTask onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load() }} /> : null}
    </div>
  )
}

function MetricChip({ label, value, sub, onClick }: { label: string; value: string; sub: string; onClick?: () => void }) {
  return (
    <div
      className={styles.kpi}
      style={{ cursor: onClick ? 'pointer' : 'default', boxShadow: 'none', padding: '12px 14px' }}
      onClick={onClick}
    >
      <div className={styles.kpiLabel}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700 }}>{value}</div>
      <div className="aai-small aai-muted">{sub}</div>
    </div>
  )
}

function TaskEditor({ task, onClose, onSaved }: { task: MarketingTask; onClose: () => void; onSaved: () => void }) {
  const [result, setResult] = useState(task.result_note || '')
  const [leads, setLeads] = useState(String(task.metric_leads || ''))
  const [cost, setCost] = useState(String(task.metric_cost || ''))
  const save = async () => {
    await api.patch(`/api/admin/marketing/tasks/${task.id}`, {
      result_note: result,
      metric_leads: Number(leads) || 0,
      metric_cost: Number(cost) || 0,
    })
    onSaved()
    onClose()
  }
  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modal} onClick={e => e.stopPropagation()}>
        <div className={styles.modalHead}><div className={styles.panelTitle}>{task.title}</div></div>
        <div className={styles.modalBody}>
          <div className={styles.field}>
            <label className={styles.label}>Что получилось / заметка</label>
            <textarea className="aai-textarea" value={result} onChange={e => setResult(e.target.value)} rows={4} placeholder="Например: 12 регистраций, 2 оплаты" />
          </div>
          <div className={styles.inlineFields}>
            <div className={styles.field}>
              <label className={styles.label}>Лидов (регистраций)</label>
              <input className="aai-input" type="number" min="0" value={leads} onChange={e => setLeads(e.target.value)} />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Потрачено, ₽</label>
              <input className="aai-input" type="number" min="0" value={cost} onChange={e => setCost(e.target.value)} />
            </div>
          </div>
        </div>
        <div className={styles.modalFoot}>
          <button className="aai-btn aai-btn-ghost" onClick={onClose}>Отмена</button>
          <button className="aai-btn aai-btn-primary" onClick={save}>Сохранить</button>
        </div>
      </div>
    </div>
  )
}

function NewTask({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [channel, setChannel] = useState('growth')
  const [phase, setPhase] = useState('Мои задачи')
  const [minutes, setMinutes] = useState('30')
  const save = async () => {
    if (!title.trim()) return
    await api.post('/api/admin/marketing/tasks', {
      title, description: desc, channel, phase, est_minutes: Number(minutes) || 30,
    })
    onSaved()
  }
  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modal} onClick={e => e.stopPropagation()}>
        <div className={styles.modalHead}><div className={styles.panelTitle}>Новая задача</div></div>
        <div className={styles.modalBody}>
          <div className={styles.field}>
            <label className={styles.label}>Название</label>
            <input className="aai-input" value={title} onChange={e => setTitle(e.target.value)} placeholder="Что нужно сделать" autoFocus />
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Описание</label>
            <textarea className="aai-textarea" value={desc} onChange={e => setDesc(e.target.value)} rows={3} />
          </div>
          <div className={styles.inlineFields}>
            <div className={styles.field}>
              <label className={styles.label}>Канал</label>
              <select className="aai-select" value={channel} onChange={e => setChannel(e.target.value)}>
                {Object.entries(CHANNELS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Фаза</label>
              <input className="aai-input" value={phase} onChange={e => setPhase(e.target.value)} />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Оценка, мин</label>
              <input className="aai-input" type="number" value={minutes} onChange={e => setMinutes(e.target.value)} />
            </div>
          </div>
        </div>
        <div className={styles.modalFoot}>
          <button className="aai-btn aai-btn-ghost" onClick={onClose}>Отмена</button>
          <button className="aai-btn aai-btn-primary" onClick={save} disabled={!title.trim()}>Добавить</button>
        </div>
      </div>
    </div>
  )
}
