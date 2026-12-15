// src/components/admin/pages/AutoDev.tsx — модуль саморазвития проекта

import { useEffect, useRef, useState } from 'react'
import styles from '../ui/ui.module.css'
import { api, type AutoTask } from '../api.js'
import { IconPlay, IconPlus, IconRefresh, IconCheck, IconX, IconRobot, IconTrash, IconSpark } from '../ui/icons.js'

type Status = { git: boolean; root: string | null; deepcode_cli: string | null; method: string; sandbox: string }

const STATUS_META: Record<string, { label: string; cls: string }> = {
  backlog: { label: 'В бэклоге', cls: 'aai-badge-free' },
  queued: { label: 'В очереди', cls: 'aai-badge-warn' },
  running: { label: 'Выполняется…', cls: 'aai-badge-accent' },
  review: { label: 'Ждёт проверки', cls: 'aai-badge-purple' },
  done: { label: 'Внедрено', cls: 'aai-badge-pro' },
  failed: { label: 'Ошибка', cls: 'aai-badge-danger' },
  rejected: { label: 'Отклонено', cls: 'aai-badge-free' },
}

const CATEGORIES: Record<string, string> = {
  ui: 'Интерфейс', seo: 'SEO', backend: 'Бэкенд', growth: 'Рост', bug: 'Исправление',
}

export function AutoDev() {
  const [tasks, setTasks] = useState<AutoTask[]>([])
  const [status, setStatus] = useState<Status | null>(null)
  const [adding, setAdding] = useState(false)
  const [openLog, setOpenLog] = useState<number | null>(null)
  const [msg, setMsg] = useState('')
  const timer = useRef<number | null>(null)

  const load = async () => {
    try {
      const [t, s] = await Promise.all([
        api.get<AutoTask[]>('/api/admin/autodev/tasks'),
        api.get<Status>('/api/admin/autodev/status'),
      ])
      setTasks(t)
      setStatus(s)
    } catch (e: any) {
      setMsg(e.message)
    }
  }

  useEffect(() => {
    load()
    timer.current = window.setInterval(() => {
      // автообновление, пока есть активные задачи
      if (document.visibilityState === 'visible') load()
    }, 5000)
    return () => { if (timer.current) window.clearInterval(timer.current) }
  }, [])

  const run = async (t: AutoTask) => {
    setMsg('')
    try {
      await api.post(`/api/admin/autodev/tasks/${t.id}/run`)
      load()
      setOpenLog(t.id)
    } catch (e: any) {
      setMsg(e.message)
    }
  }

  const approve = async (t: AutoTask, deploy: boolean) => {
    try {
      const res = await api.post<{ deploy_log: string }>(`/api/admin/autodev/tasks/${t.id}/approve`, { deploy })
      setMsg(deploy ? `Внедрено${res.deploy_log ? ' и задеплоено' : ''}.` : 'Внедрено в main.')
      load()
    } catch (e: any) {
      setMsg(e.message)
    }
  }

  const active = tasks.filter(t => t.status === 'running' || t.status === 'queued').length

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.pageTitle}>Авторазвитие проекта</h1>
          <p className={styles.pageSub}>
            AI-модуль, который сам пишет задачи, предлагает код и ждёт вашего подтверждения
          </p>
        </div>
        <div className="aai-row">
          <button className="aai-btn aai-btn-ghost" onClick={load}><IconRefresh size={16} /> Обновить</button>
          <button className="aai-btn aai-btn-primary" onClick={() => setAdding(true)}><IconPlus size={16} /> Новая задача</button>
        </div>
      </div>

      {status ? (
        <div className={styles.panel} style={{ gap: 10 }}>
          <div className="aai-row" style={{ flexWrap: 'wrap', gap: 16 }}>
            <span className="aai-row" style={{ gap: 6 }}>
              <span className={styles.dot} style={{ background: status.git ? 'var(--aai-green)' : 'var(--aai-red)' }} />
              <span className="aai-small">{status.git ? 'Git-репозиторий подключён' : 'Проект не в Git — нужен git init'}</span>
            </span>
            <span className="aai-small aai-muted">Метод: <b>{status.method === 'deepcode' ? 'DeepCode CLI' : 'DeepSeek API'}</b></span>
            <span className="aai-small aai-muted">DeepCode CLI: {status.deepcode_cli || 'не найден'}</span>
            {active > 0 ? <span className="aai-badge aai-badge-accent">{active} в работе</span> : null}
          </div>
          <p className="aai-small aai-muted" style={{ margin: 0, lineHeight: 1.55 }}>
            <b>Как это работает.</b> Модуль берёт задачу, отправляет её модели вместе с контекстом проекта,
            применяет патчи в изолированной копии, прогоняет проверку синтаксиса, сборку фронтенда и
            smoke-тест сервера. Только если всё прошло — создаёт отдельную ветку
            <code> autodev/*</code>. В <b>main</b> изменения попадают лишь после кнопки «Внедрить».
            БД, ключи и настройки не затрагиваются.
          </p>
        </div>
      ) : null}

      {msg ? <div className="aai-badge aai-badge-accent" style={{ alignSelf: 'flex-start' }}>{msg}</div> : null}

      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Задачи</h2>
          <span className={styles.panelHint}><IconRobot size={13} /> планировщик пополняет бэклог сам</span>
        </div>

        {tasks.length === 0 ? (
          <div className="aai-empty">
            Пока нет задач. Нажмите «Новая задача» или подождите — планировщик добавит идею автоматически.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {tasks.map(t => {
              const meta = STATUS_META[t.status] || STATUS_META.backlog
              return (
                <div key={t.id} style={{ border: '1px solid var(--aai-border)', borderRadius: 12, padding: 14 }}>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <div className="aai-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 600, fontSize: 14 }}>{t.title}</span>
                        <span className={`aai-badge ${meta.cls}`}>{meta.label}</span>
                        <span className="aai-small aai-muted">{CATEGORIES[t.category] || t.category}</span>
                        {t.source === 'ai' ? <span className="aai-badge aai-badge-purple" style={{ fontSize: 10 }}>идея AI</span> : null}
                      </div>
                      {t.description ? <p className="aai-small aai-muted" style={{ margin: '6px 0 0', lineHeight: 1.5 }}>{t.description}</p> : null}
                      {t.summary ? <p className="aai-small" style={{ margin: '6px 0 0', color: 'var(--aai-text-2)' }}>✓ {t.summary}</p> : null}
                      {t.diff_stat ? <pre className="aai-mono" style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap', color: 'var(--aai-text-3)', fontSize: 11.5 }}>{t.diff_stat}</pre> : null}
                    </div>

                    <div className="aai-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      {(t.status === 'backlog' || t.status === 'failed' || t.status === 'rejected') ? (
                        <button className="aai-btn aai-btn-primary aai-btn-sm" onClick={() => run(t)}><IconPlay size={14} /> Выполнить</button>
                      ) : null}
                      {t.status === 'review' ? (
                        <>
                          <button className="aai-btn aai-btn-soft aai-btn-sm" onClick={() => approve(t, false)}><IconCheck size={14} /> Внедрить</button>
                          <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={() => approve(t, true)} title="Слить и задеплоить на PROD">+ PROD</button>
                          <button className="aai-btn aai-btn-danger aai-btn-sm" onClick={async () => { await api.post(`/api/admin/autodev/tasks/${t.id}/reject`); load() }}><IconX size={14} /></button>
                        </>
                      ) : null}
                      {t.log ? (
                        <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={() => setOpenLog(openLog === t.id ? null : t.id)}>Лог</button>
                      ) : null}
                      {t.status !== 'running' ? (
                        <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={async () => { if (confirm('Удалить задачу?')) { await api.del(`/api/admin/autodev/tasks/${t.id}`); load() } }}><IconTrash size={13} /></button>
                      ) : (
                        <span className="aai-spinner" style={{ width: 18, height: 18, borderWidth: 2 }} />
                      )}
                    </div>
                  </div>
                  {openLog === t.id && t.log ? (
                    <pre style={{
                      marginTop: 12, padding: 12, background: 'var(--aai-bg-soft)', borderRadius: 9,
                      fontSize: 11.5, lineHeight: 1.5, maxHeight: 320, overflow: 'auto', whiteSpace: 'pre-wrap',
                      fontFamily: 'ui-monospace, Menlo, monospace', color: 'var(--aai-text-2)',
                    }}>{t.log}</pre>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {adding ? <NewAutoTask onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load() }} /> : null}
    </div>
  )
}

function NewAutoTask({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [cat, setCat] = useState('ui')
  const [saving, setSaving] = useState(false)
  const save = async () => {
    if (!title.trim()) return
    setSaving(true)
    try {
      await api.post('/api/admin/autodev/tasks', { title, description: desc, category: cat })
      onSaved()
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modal} onClick={e => e.stopPropagation()}>
        <div className={styles.modalHead}><div className={styles.panelTitle}>Новая задача для AI</div></div>
        <div className={styles.modalBody}>
          <div className={styles.field}>
            <label className={styles.label}>Что нужно сделать</label>
            <input className="aai-input" value={title} onChange={e => setTitle(e.target.value)} placeholder="Например: добавить экспорт клиентов в CSV" autoFocus />
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Подробности (чем точнее, тем лучше)</label>
            <textarea className="aai-textarea" value={desc} onChange={e => setDesc(e.target.value)} rows={4} placeholder="Какие файлы затрагиваются, какое поведение ожидается…" />
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Категория</label>
            <select className="aai-select" value={cat} onChange={e => setCat(e.target.value)}>
              {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="aai-row aai-small aai-muted">
            <IconSpark size={14} />
            Задача будет выполнена в изолированной копии, а результат — только в отдельной ветке.
          </div>
        </div>
        <div className={styles.modalFoot}>
          <button className="aai-btn aai-btn-ghost" onClick={onClose}>Отмена</button>
          <button className="aai-btn aai-btn-primary" onClick={save} disabled={!title.trim() || saving}>Создать</button>
        </div>
      </div>
    </div>
  )
}
