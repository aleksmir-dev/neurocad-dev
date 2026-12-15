// src/components/admin/pages/DevChat.tsx — чат с ассистентом-разработчиком
//
// Задача → ассистент правит код в ЧЕРНОВИКЕ (test.assistent-ai.ru) →
// владелец проверяет на тесте → кнопка «Применить» переносит в боевой.

import { useCallback, useEffect, useRef, useState } from 'react'
import styles from '../ui/ui.module.css'
import { api } from '../api.js'

type Step = { tool: string; args: string; result: string }
type Msg = {
  role: 'user' | 'assistant'
  text: string
  steps?: Step[]
  changed?: string[]
}

const TOOL_LABEL: Record<string, string> = {
  list_files: 'список файлов',
  read_file: 'чтение',
  read_lines: 'чтение строк',
  search: 'поиск',
  write_file: 'запись',
  apply_patch: 'правка',
  run: 'проверка',
}

export function DevChat() {
  const [messages, setMessages] = useState<Msg[]>([])
  const [task, setTask] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [changed, setChanged] = useState<string[]>([])
  const [applied, setApplied] = useState('')
  const bottom = useRef<HTMLDivElement>(null)

  const loadChanges = useCallback(async () => {
    try {
      const d = await api.get<{ files: string[] }>('/api/agent-chat/dev/changes')
      setChanged(d.files || [])
    } catch {
      setChanged([])
    }
  }, [])

  useEffect(() => {
    loadChanges()
  }, [loadChanges])

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, busy])

  const send = async () => {
    const text = task.trim()
    if (!text || busy) return
    setErr('')
    setApplied('')
    setTask('')
    setMessages(m => [...m, { role: 'user', text }])
    setBusy(true)
    try {
      const history = messages.map(m => ({
        role: m.role,
        content: m.text,
      }))
      const d = await api.post<any>('/api/agent-chat/dev', { task: text, history })
      setMessages(m => [
        ...m,
        {
          role: 'assistant',
          text: d.reply || 'Готово',
          steps: d.steps || [],
          changed: d.changed || [],
        },
      ])
      loadChanges()
    } catch (e: any) {
      setErr(e.message || 'Ассистент не смог выполнить задачу')
    } finally {
      setBusy(false)
    }
  }

  const applyAll = async () => {
    if (!changed.length) return
    setBusy(true)
    setErr('')
    try {
      const d = await api.post<any>('/api/agent-chat/dev/apply', { files: changed })
      setApplied(d.message || 'Применено')
      setChanged([])
    } catch (e: any) {
      setErr(e.message || 'Не удалось применить')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.page} style={{ height: '100%', minHeight: 0 }}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.pageTitle}>Разработка</h1>
          <p className={styles.pageSub}>
            Задача → правка в черновике test.assistent-ai.ru → «Применить»
          </p>
        </div>
        <a
          className="aai-btn aai-btn-ghost"
          href="https://test.assistent-ai.ru"
          target="_blank"
          rel="noreferrer"
        >
          Открыть тест ↗
        </a>
      </div>

      {/* Плашка изменений черновика */}
      {changed.length > 0 && (
        <div
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 12, flexWrap: 'wrap', padding: '12px 16px', borderRadius: 12,
            background: 'var(--aai-accent-soft)', marginBottom: 12,
          }}
        >
          <div style={{ fontSize: 13.5 }}>
            <b>В черновике изменено файлов: {changed.length}</b>
            <div className="aai-small aai-muted" style={{ marginTop: 2 }}>
              {changed.slice(0, 4).join(', ')}
              {changed.length > 4 ? ` и ещё ${changed.length - 4}` : ''}
            </div>
          </div>
          <button className="aai-btn aai-btn-primary aai-btn-sm" onClick={applyAll} disabled={busy}>
            Применить в боевой
          </button>
        </div>
      )}

      {applied && (
        <div className="aai-small" style={{ color: '#1a7f37', marginBottom: 10 }}>
          ✓ {applied}
        </div>
      )}
      {err && (
        <div className="aai-badge aai-badge-danger" style={{ alignSelf: 'flex-start', marginBottom: 10 }}>
          {err}
        </div>
      )}

      {/* Лента */}
      <div
        className={styles.panel}
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 16, marginBottom: 12 }}
      >
        {messages.length === 0 && (
          <div className="aai-empty" style={{ maxWidth: 460, margin: '40px auto', textAlign: 'center' }}>
            Напишите задачу — например: «Добавь на страницу реквизитов телефон»
            <br />
            <br />
            Ассистент правит код в черновике, вы проверяете на тесте,
            затем жмёте «Применить».
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} style={{ marginBottom: 18 }}>
            <div
              style={{
                display: 'inline-block', maxWidth: '85%', padding: '10px 14px',
                borderRadius: 12, fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap',
                background: m.role === 'user' ? 'var(--aai-accent)' : 'var(--aai-bg-2, #f5f6f8)',
                color: m.role === 'user' ? '#fff' : 'var(--aai-text)',
                marginLeft: m.role === 'user' ? 'auto' : 0,
                float: m.role === 'user' ? 'right' : 'none',
              }}
            >
              {m.text}
            </div>
            <div style={{ clear: 'both' }} />

            {m.steps && m.steps.length > 0 && (
              <div className="aai-small aai-muted" style={{ marginTop: 8, paddingLeft: 4 }}>
                {m.steps.map((s, j) => (
                  <div key={j}>
                    · {TOOL_LABEL[s.tool] || s.tool} — {s.result}
                  </div>
                ))}
              </div>
            )}

            {m.changed && m.changed.length > 0 && (
              <div className="aai-small" style={{ marginTop: 6, color: '#1a7f37' }}>
                изменено: {m.changed.join(', ')}
              </div>
            )}
          </div>
        ))}

        {busy && (
          <div className="aai-small aai-muted" style={{ marginTop: 8 }}>
            Ассистент работает в черновике…
          </div>
        )}
        <div ref={bottom} />
      </div>

      {/* Ввод */}
      <div style={{ display: 'flex', gap: 10 }}>
        <textarea
          className="aai-input"
          rows={2}
          placeholder="Опишите задачу: что изменить и на какой странице…"
          value={task}
          onChange={e => setTask(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send()
          }}
          style={{ flex: 1, resize: 'none', fontFamily: 'inherit' }}
        />
        <button
          className="aai-btn aai-btn-primary"
          onClick={send}
          disabled={busy || !task.trim()}
          style={{ alignSelf: 'stretch', padding: '0 22px' }}
        >
          {busy ? '…' : 'Отправить'}
        </button>
      </div>
    </div>
  )
}
