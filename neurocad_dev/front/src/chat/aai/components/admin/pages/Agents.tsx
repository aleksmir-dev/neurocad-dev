// src/components/admin/pages/Agents.tsx — управление агентами проекта

import { useEffect, useState } from 'react'
import styles from '../ui/ui.module.css'
import { api } from '../api.js'
import { IconRefresh, IconRobot, IconSpark, IconCheck } from '../ui/icons.js'
import { SafeBlock } from '../ui/SafeBlock.js'
import { AgentChat } from '../../agentChat/AgentChat.js'

type Agent = {
  name: string
  status: string
  last_action: string
  last_action_ts?: string
  last_thought_at: string | null
  spent_today_rub: number
  spent_total_rub: number
  idle_ticks: number
}

type Overview = {
  goal_rub: number
  progress: {
    revenue_rub: number
    users_total: number
    users_pro: number
    visitors_unique: number
    blog_posts: number
    pro_needed_for_goal: number
    progress_pct: number
  }
  stopped: boolean
  // полная остановка: агентов нельзя запустить без явного решения владельца
  sealed?: boolean
  seal_reason?: string | null
  daily_limit_rub: number
  agents: Agent[]
  plan: { day: string; diagnosis: string; status: string; tasks_total: number; tasks_done: number; result: string } | null
  task_counts?: {
    total: number
    open: number
    done: number
    review: number
    failed: number
    by_source: Record<string, number>
  }
  tasks: { id: number; title: string; status: string; category: string; source: string }[]
  requests: { id: number; kind: string; title: string; body: string; from: string; ts: string }[]
  feed: { id: number; agent: string; kind: string; text: string; ts: string }[]
}

/** Безопасное форматирование: undefined из сети не должен ронять экран.
 *  Именно это ломало страницу «Агенты»: WebSocket присылал состояние без
 *  поля spent_total_rub, а код вызывал .toFixed() на undefined. */
const num = (v: unknown, digits = 2) =>
  typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '0'

const AGENT_LABEL: Record<string, string> = {
  director: 'Директор',
  builder: 'Конструктор',
  chat: 'Агент-чат',
  owner: 'Вы',
  system: 'Система',
}

const STATUS: Record<string, { label: string; cls: string }> = {
  idle: { label: 'свободен', cls: 'aai-badge-free' },
  thinking: { label: 'думает', cls: 'aai-badge-warn' },
  working: { label: 'работает', cls: 'aai-badge-pro' },
  blocked: { label: 'нужна помощь', cls: 'aai-badge-danger' },
  stopped: { label: 'остановлен', cls: 'aai-badge-free' },
}

const TASK_STATUS: Record<string, { label: string; cls: string }> = {
  backlog: { label: 'в очереди', cls: 'aai-badge-free' },
  queued: { label: 'готовится', cls: 'aai-badge-warn' },
  running: { label: 'делается', cls: 'aai-badge-warn' },
  review: { label: 'проверено', cls: 'aai-badge-purple' },
  done: { label: 'готово', cls: 'aai-badge-pro' },
  failed: { label: 'ошибка', cls: 'aai-badge-danger' },
  rejected: { label: 'отклонено', cls: 'aai-badge-free' },
  cancelled_by_owner: { label: 'отменено', cls: 'aai-badge-free' },
  archived: { label: 'архив', cls: 'aai-badge-free' },
  paused: { label: 'пауза', cls: 'aai-badge-free' },
}

export function Agents() {
  const [data, setData] = useState<Overview | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [answer, setAnswer] = useState<Record<number, string>>({})

  const [loadError, setLoadError] = useState('')
  const [live, setLive] = useState(false)
  const [pulse, setPulse] = useState('')

  const flash = (text: string) => {
    setPulse(text)
    setTimeout(() => setPulse(''), 2500)
  }

  /** Частичное обновление из WebSocket: держим уже загруженные реквесты. */
  const applySnapshot = (snap: any) => {
    setData(prev => ({
      ...(prev || ({} as Overview)),
      progress: snap.progress ?? prev?.progress,
      stopped: snap.stopped,
      daily_limit_rub: snap.daily_limit_rub,
      agents: snap.agents ?? prev?.agents ?? [],
      tasks: snap.tasks ?? prev?.tasks ?? [],
      plan: snap.plan ?? prev?.plan ?? null,
      feed: snap.feed ?? prev?.feed ?? [],
      requests: prev?.requests ?? [],
      goal_rub: prev?.goal_rub ?? 100000,
    } as Overview))
  }

  const load = () => {
    setLoading(true)
    setLoadError('')
    api.get<Overview>('/api/admin/agents/overview')
      .then(d => {
        setData(d)
      })
      .catch(e => {
        // Раньше при ошибке экран показывал нули и «Ошибка» без причины —
        // выглядело так, будто агенты не работают. Теперь говорим, в чём дело.
        setLoadError(e?.message || 'Не удалось получить данные')
      })
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    load()
    // агенты пишут сами — раз в 20 секунд подстраховка.
    // На скрытой вкладке не опрашиваем: открытая на ночь вкладка
    // генерировала более тысячи запросов в сутки.
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, 20000)
    return () => clearInterval(t)
  }, [])

  // -------- Живой канал через WebSocket --------
  // Сервер сам присылает изменения (новые сообщения, смена статуса задач),
  // поэтому экран обновляется мгновенно, без перезагрузки.
  useEffect(() => {
    let ws: WebSocket | null = null
    let stop = false
    let retry: ReturnType<typeof setTimeout> | null = null

    const connect = () => {
      if (stop) return
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
      const url = `${proto}://${window.location.host}/ws/agents`
      console.log('[WS агентов] подключаюсь:', url)
      ws = new WebSocket(url)

      // Диагностика: без этого в консоли было пусто и нельзя понять,
      // жив ли канал. Теперь каждое событие видно в консоли браузера.
      ws.onopen = () => {
        console.log('[WS агентов] соединение открыто')
        setLive(true)
      }

      ws.onmessage = (ev) => {
        try {
          const d = JSON.parse(ev.data)
          if (d.type !== 'ping') {
            console.log('[WS агентов] событие:', d.type, d.changes || '')
          }
          if (d.type === 'ping') {
            setLive(true)
            return
          }
          setLive(true)
          if (d.type === 'snapshot') {
            applySnapshot(d)
          } else if (d.type === 'update' && d.snapshot) {
            applySnapshot(d.snapshot)
            // подсвечиваем, что именно изменилось, чтобы это не прошло незаметно
            if ((d.changes || []).includes('new_messages')) flash('Новое сообщение агента')
            if ((d.changes || []).includes('tasks_changed')) flash('Задачи обновлены')
            if ((d.changes || []).includes('stop_toggled')) flash('Статус изменён')
          }
        } catch {
          /* битый кадр игнорируем */
        }
      }
      ws.onclose = (e) => {
        setLive(false)
        console.warn('[WS агентов] закрыт, код', e.code, '— переподключаюсь через 3 с')
        if (!stop) retry = setTimeout(connect, 3000)
      }
      ws.onerror = (e) => {
        setLive(false)
        console.error('[WS агентов] ошибка соединения', e)
      }
    }

    connect()
    return () => {
      stop = true
      if (retry) clearTimeout(retry)
      ws?.close()
    }
  }, [])

  const act = async (path: string, label: string) => {
    setBusy(path)
    setMsg('')
    try {
      const r = await api.post<any>(path, {})
      setMsg(
        path.includes('think')
          ? `Директор подумал: поставил задач ${r.tasks_created ?? 0}`
          : path.includes('stop') ? 'Агенты остановлены'
          : path.includes('resume') ? 'Агенты возобновили работу'
          : label,
      )
      load()
    } catch (e: any) {
      setMsg(e.message || 'Ошибка')
    } finally {
      setBusy('')
    }
  }

  const sendAnswer = async (id: number) => {
    const text = (answer[id] || '').trim()
    if (!text) return
    await api.post(`/api/admin/agents/requests/${id}/answer`, { answer: text })
    setMsg('Ответ передан агенту')
    load()
  }

  // какая задача выполняется прямо сейчас — для кнопки отмены
  const runningTask = data?.tasks?.find(t => t.status === 'running' || t.status === 'queued')

  const p = data?.progress
  const progressPct = Math.min(100, p?.progress_pct ?? 0)

  return (
    <div className="agents-layout">
      {/* ЛЕВАЯ ЧАСТЬ: заголовок → прогресс → карточки → план → задачи+лента */}
      <div className="agents-main">
      <div className={styles.pageHead} style={{ flexShrink: 0 }}>
        <div>
          <h1 className={styles.pageTitle}>Агенты</h1>
          <p className={styles.pageSub}>
            Цель: {data ? data.goal_rub.toLocaleString('ru-RU') : '100 000'} ₽/мес ·
            нужен {p?.pro_needed_for_goal ?? 200} Pro-клиентов
            {' · '}
            <span style={{ color: live ? 'var(--aai-green)' : 'var(--aai-text-3)' }}>
              {live ? '● в реальном времени' : '○ переподключение…'}
            </span>
          </p>
        </div>
        <div className="aai-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="aai-btn aai-btn-ghost" onClick={load}>
            <IconRefresh size={16} /> Обновить
          </button>
          <button
            className="aai-btn aai-btn-soft aai-btn-sm"
            disabled={!!busy}
            onClick={() => act('/api/admin/agents/think', 'Директор подумал')}
          >
            <IconSpark size={14} /> {busy.includes('think') ? 'Думает…' : 'Дать план сейчас'}
          </button>
          {data?.stopped ? (
            <button className="aai-btn aai-btn-primary aai-btn-sm" onClick={() => act('/api/admin/agents/resume', 'Запущено')}>
              Запустить
            </button>
          ) : (
            <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={() => act('/api/admin/agents/stop', 'Остановлено')}>
              Стоп
            </button>
          )}
          {runningTask ? (
            <button
              className="aai-btn aai-btn-ghost aai-btn-sm"
              style={{ color: 'var(--aai-red)', borderColor: 'var(--aai-red)' }}
              disabled={busy === 'cancel'}
              onClick={async () => {
                if (!window.confirm(`Отменить задачу #${runningTask.id}?`)) return
                setBusy('cancel')
                try {
                  await api.post('/api/admin/agents/cancel-task', {})
                  setMsg('Выполнение задачи отменено')
                  load()
                } catch (e: any) {
                  setMsg(e.message || 'Не удалось отменить')
                } finally {
                  setBusy('')
                }
              }}
            >
              {busy === 'cancel' ? 'Отменяю…' : 'Отменить выполнение'}
            </button>
          ) : null}
        </div>
      </div>

      {msg ? <div className="aai-badge aai-badge-accent" style={{ alignSelf: 'flex-start' }}>{msg}</div> : null}

      {/* Честно объясняем, почему данные не меняются: агенты стоят на паузе */}
      {data?.stopped ? (
        <div className="aai-badge aai-badge-warn" style={{ alignSelf: 'flex-start', height: 'auto', padding: '8px 14px' }}>
          Агенты на паузе{data.sealed ? ' (запечатаны)' : ''} — поэтому данные в карточках
          не обновляются и задачи не выполняются.
          {' '}Причина: {data.seal_reason || 'остановлено владельцем'}
        </div>
      ) : null}
      {pulse ? (
        <div
          className="aai-badge aai-badge-accent"
          style={{ alignSelf: 'flex-start', animation: 'none' }}
        >
          ⚡ {pulse}
        </div>
      ) : null}

      {loadError ? (
        <div className="aai-badge aai-badge-danger" style={{ padding: '10px 14px', gap: 10, height: 'auto' }}>
          <span>Не удалось загрузить данные агентов: {loadError}</span>
          <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={load}>Повторить</button>
        </div>
      ) : null}

      {/* Прогресс к цели */}
      <div className={styles.panel} style={{ gap: 10, flexShrink: 0 }}>
        <div className="aai-row" style={{ justifyContent: 'space-between' }}>
          <span className="aai-small aai-muted">Прогресс к цели</span>
          <span className="aai-small"><b>{progressPct}%</b></span>
        </div>
        <div style={{ height: 10, borderRadius: 6, background: 'var(--aai-bg-soft)', overflow: 'hidden' }}>
          <div
            style={{
              width: `${Math.max(0.5, progressPct)}%`, height: '100%',
              background: 'linear-gradient(90deg, var(--aai-accent), var(--aai-purple))',
            }}
          />
        </div>
        <div
          className="aai-small aai-muted"
          style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}
        >
          {p ? (
            <>
              Выручка {p.revenue_rub} ₽ · клиентов {p.users_total} (Pro: {p.users_pro}) ·
              посетителей {p.visitors_unique} · статей {p.blog_posts}
            </>
          ) : (
            'Данные загружаются…'
          )}
        </div>
      </div>

      {/* Состояние агентов */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 12 }}>
        <SafeBlock title="Карточки агентов">
        {(data?.agents ?? []).map(a => {
          const st = STATUS[a.status] || { label: a.status, cls: 'aai-badge-free' }
          return (
            <div
              key={a.name}
              className={styles.panel}
              style={{ gap: 6, height: 146, overflow: 'hidden', flexShrink: 0 }}
            >
              <div className="aai-row" style={{ gap: 8 }}>
                <IconRobot size={16} />
                <b style={{ flex: 1 }}>{AGENT_LABEL[a.name] || a.name}</b>
                <span className={`aai-badge ${st.cls}`}>{st.label}</span>
              </div>
              {/* Высота зафиксирована: длинный текст обрезается, а не растягивает
                  карточку. Иначе при каждом событии агента макет «прыгал». */}
              <div
                className="aai-small aai-muted"
                title={a.last_action || ''}
                style={{
                  height: 40,
                  lineHeight: '20px',
                  overflow: 'hidden',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                }}
              >
                {a.last_action || 'пока ничего не делал'}
                {a.last_action_ts ? (
                  <span style={{ color: 'var(--aai-text-3)' }}> · {a.last_action_ts}</span>
                ) : null}
              </div>
              <div className="aai-small" style={{ color: 'var(--aai-text-3)' }}>
                сегодня {num(a.spent_today_rub, 3)} ₽ · всего {num(a.spent_total_rub, 2)} ₽
                {a.last_thought_at ? ` · думал ${a.last_thought_at}` : ''}
              </div>
            </div>
          )
        })}
        </SafeBlock>
      </div>

      {loading && !data ? <div className="aai-skeleton" style={{ height: 200 }} /> : null}

      {/* Вопросы от агентов */}
      {(data?.requests ?? []).length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(data?.requests ?? []).map(r => (
            <div key={r.id} className={styles.panel} style={{ gap: 10, borderLeft: '3px solid var(--aai-amber)' }}>
              <div className="aai-row" style={{ gap: 8 }}>
                <b>{r.title}</b>
                <span className="aai-small aai-muted">от {AGENT_LABEL[r.from] || r.from} · {r.ts}</span>
              </div>
              <div className="aai-small" style={{ lineHeight: 1.6 }}>{r.body}</div>
              <div className="aai-row" style={{ gap: 8 }}>
                <input
                  className="aai-input"
                  style={{ flex: 1 }}
                  placeholder="Ваш ответ агенту…"
                  value={answer[r.id] || ''}
                  onChange={e => setAnswer({ ...answer, [r.id]: e.target.value })}
                />
                <button className="aai-btn aai-btn-primary aai-btn-sm" onClick={() => sendAnswer(r.id)}>
                  <IconCheck size={13} /> Ответить
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* План директора */}
      {data?.plan ? (
        <div
          className={styles.panel}
          style={{
            gap: 8,
            // Фиксированная высота: диагноз директора бывает длиннее или короче,
            // и без ограничения блок «План» растягивал страницу при обновлении.
            height: 132,
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          <div className="aai-row" style={{ gap: 8 }}>
            <b>План на {data.plan.day}</b>
            <span className="aai-small aai-muted">
              из плана выполнено {data.plan.tasks_done} из {data.plan.tasks_total}
            </span>
          </div>
          <div
            className="aai-small"
            title={data.plan.diagnosis}
            style={{
              lineHeight: 1.6,
              overflow: 'hidden',
              display: '-webkit-box',
              WebkitLineClamp: 3,
              WebkitBoxOrient: 'vertical',
            }}
          >
            {data.plan.diagnosis}
          </div>
          {data.plan.result ? (
            <div
              className="aai-small aai-muted"
              style={{
                overflow: 'hidden',
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
              }}
              title={data.plan.result}
            >
              Итог: {data.plan.result}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Задачи */}
      {/* Низ экрана: задачи слева (растягиваются), лента справа */}
      <div className="agents-bottom-grid">
      {/* внутри: задачи (1-я) и лента (2-я) */}
      <div className={`agents-tasks ${styles.panel}`} style={{ minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div className="aai-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, flexShrink: 0 }}>
          <b>Задачи</b>
          {data?.task_counts ? (
            <span className="aai-small aai-muted">
              всего {data.task_counts.total} · в очереди {data.task_counts.open} ·
              на проверке {data.task_counts.review} · готово {data.task_counts.done} ·
              с ошибкой {data.task_counts.failed}
            </span>
          ) : null}
        </div>
        <div className="aai-small" style={{ color: 'var(--aai-text-3)', marginBottom: 4 }}>
          Конструктор берёт по одной задаче: правит код → проверяет → публикует.
          Задачи не бросаются недоделанными.
        </div>
        {data?.task_counts?.by_source ? (
          <div className="aai-small" style={{ color: 'var(--aai-text-3)', marginBottom: 6 }}>
            от директора: {data.task_counts.by_source.director ?? 0} ·
            от владельца: {data.task_counts.by_source.owner ?? 0} ·
            идеи: {data.task_counts.by_source.ai ?? 0}
          </div>
        ) : null}
        {!data ? (
          <div className="aai-empty">Загрузка…</div>
        ) : data.tasks.length === 0 ? (
          <div className="aai-empty">Задач пока нет — нажмите «Дать план сейчас»</div>
        ) : (
          <div
            className={styles.tableWrap}
            style={{
              // minHeight здесь был грубой ошибкой: контейнер не мог сжаться
              // и вылезал за пределы панели. Теперь он занимает ровно
              // оставшееся место и прокручивается внутри.
              overflowY: 'auto',
              flex: '1 1 0',
              minHeight: 0,
            }}
          >
            <table className={`${styles.table} agents-tasks-table`}>
              <thead style={{ position: 'sticky', top: 0, background: 'var(--aai-bg-elev)', zIndex: 1 }}>
                <tr>
                  <th>№</th>
                  <th>Задача</th>
                  <th>От кого</th>
                  <th>Статус</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(data?.tasks ?? []).map(t => {
                  const st = TASK_STATUS[t.status] || { label: t.status, cls: 'aai-badge-free' }
                  return (
                    <tr key={t.id}>
                      <td className="aai-small aai-muted">{t.id}</td>
                      <td>{t.title}</td>
                      <td className="aai-small aai-muted">
                        {t.source === 'director' ? 'директор' : t.source}
                      </td>
                      <td><span className={`aai-badge ${st.cls}`}>{st.label}</span></td>
                      <td>
                        <button
                          title="Удалить задачу"
                          onClick={async () => {
                            if (!window.confirm(`Удалить задачу ${t.id}?`)) return
                            try {
                              await api.post(`/api/admin/agents/tasks/${t.id}/delete`, {})
                              load()
                            } catch (e: any) {
                              setMsg(e.message || 'Не удалось удалить')
                            }
                          }}
                          style={{
                            border: 'none', background: 'none', cursor: 'pointer',
                            color: 'var(--aai-text-3)', fontSize: 15, padding: 2,
                          }}
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Лента справа: своя прокрутка на всю высоту */}
      <SafeBlock title="Лента агентов">
      <div className={`agents-feed ${styles.panel}`} style={{ gap: 10, minHeight: 0, display: 'flex', flexDirection: 'column', height: '100%' }}>
        <b style={{ flexShrink: 0 }}>Лента агентов</b>
        {(data?.feed ?? []).length === 0 ? (
          <div className="aai-empty">Пока тихо</div>
        ) : (
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            overflowY: 'auto',
            flex: 1,
            minHeight: 0,
            paddingRight: 6,
          }}>
            {(data?.feed ?? []).map(m => (
              <div key={m.id} style={{ display: 'flex', gap: 10 }}>
                <span className="aai-small aai-muted" style={{ width: 84, flexShrink: 0 }}>{m.ts}</span>
                <div className="aai-small" style={{ lineHeight: 1.6 }}>
                  <b>{AGENT_LABEL[m.agent] || m.agent}:</b> {m.text}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      </SafeBlock>

      </div>{/* конец сетки: задачи | лента */}
      </div>{/* конец левой части страницы */}

      {/* ПРАВАЯ КОЛОНКА: агент чата на всю высоту экрана */}
      <div className="agents-side">
        <div className={styles.panel} style={{ padding: 0, overflow: 'hidden', height: '100%', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--aai-border)', flexShrink: 0 }}>
            <b>Агент чата</b>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <AgentChat compact />
          </div>
        </div>
      </div>
    </div>
  )
}
