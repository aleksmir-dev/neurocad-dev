// src/components/agentChat/AgentChat.tsx — собеседник «Агенты проекта»

import { useEffect, useRef, useState } from 'react'
import styles from './AgentChat.module.css'

interface Msg {
  id: number
  agent: string
  kind: string
  text: string
  ts: string
}

const LABEL: Record<string, string> = {
  director: 'Директор',
  builder: 'Конструктор',
  chat: 'Агент-чат',
  owner: 'Вы',
  system: 'Система',
}

/**
 * Чат с агентами проекта.
 *
 * Здесь владелец разговаривает с директором словами: спрашивает статус,
 * отвечает на вопросы (ключи, согласования), даёт указания.
 * Сообщение «что по плану» заставляет директора подумать сразу.
 */
export function AgentChat({ compact = false }: { compact?: boolean } = {}) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [err, setErr] = useState('')
  const bottom = useRef<HTMLDivElement>(null)

  const load = () => {
    fetch('/api/agent-chat/thread')
      .then(r => r.json())
      .then(d => setMsgs(d.messages || []))
      .catch(() => setErr('Не удалось загрузить переписку'))
  }

  const [live, setLive] = useState(false)

  // Живой канал: сообщения агентов приходят мгновенно
  useEffect(() => {
    let ws: WebSocket | null = null
    let stopped = false
    let retry: ReturnType<typeof setTimeout> | null = null

    const connect = () => {
      if (stopped) return
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
      ws = new WebSocket(`${proto}://${window.location.host}/api/agents/ws`)
      ws.onmessage = (ev) => {
        try {
          const d = JSON.parse(ev.data)
          setLive(true)
          if (d.type === 'snapshot' || d.type === 'update') {
            const feed = (d.type === 'snapshot' ? d.feed : d.snapshot?.feed) || []
            if (feed.length) {
              setMsgs(feed.map((m: any) => ({
                id: m.id,
                agent: m.agent,
                kind: m.kind,
                text: m.text,
                ts: m.ts,
              })))
            }
          }
        } catch {
          /* игнорируем битые кадры */
        }
      }
      ws.onclose = () => {
        setLive(false)
        if (!stopped) retry = setTimeout(connect, 3000)
      }
      ws.onerror = () => setLive(false)
    }

    connect()
    return () => {
      stopped = true
      if (retry) clearTimeout(retry)
      ws?.close()
    }
  }, [])

  useEffect(() => {
    load()
    // подстраховка на случай обрыва сокета
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [msgs.length])

  const send = async () => {
    const value = text.trim()
    if (!value || sending) return
    setSending(true)
    setErr('')
    try {
      const res = await fetch('/api/agent-chat/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: value }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        setErr(d.detail || 'Не отправлено')
      } else {
        setText('')
        load()
      }
    } catch {
      setErr('Ошибка сети')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className={styles.wrap} style={compact ? { background: 'transparent' } : undefined}>
      {!compact ? (
      <div className={styles.head}>
        <div>
          <div className={styles.title}>Агенты проекта</div>
          <div className={styles.sub}>
            Директор, конструктор и агент-чат · цель 100 000 ₽/мес
            {' · '}
            <span style={{ color: live ? 'var(--aai-green)' : 'var(--aai-text-3)' }}>
              {live ? '● онлайн' : '○ подключение…'}
            </span>
          </div>
        </div>
      </div>
      ) : null}

      <div className={styles.feed} style={compact ? { padding: '12px 14px' } : undefined}>
        {msgs.length === 0 ? (
          <div className={styles.empty}>
            Здесь появятся мысли директора, отчёты конструктора и замечания клиентов.
            Напишите «что по плану» — директор подумает сразу.
          </div>
        ) : (
          msgs.map(m => (
            <div
              key={m.id}
              className={`${styles.msg} ${m.agent === 'owner' ? styles.owner : ''}`}
            >
              <div className={styles.meta}>
                <span className={styles.who}>{LABEL[m.agent] || m.agent}</span>
                <span className={styles.time}>{m.ts}</span>
              </div>
              <div className={styles.text}>{m.text}</div>
            </div>
          ))
        )}
        <div ref={bottom} />
      </div>

      {err ? <div className={styles.err}>{err}</div> : null}

      <div className={styles.inputRow}>
        <textarea
          className={styles.input}
          rows={2}
          placeholder="Спросите директора или ответьте на его вопрос…"
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send()
            }
          }}
        />
        <button className={styles.send} onClick={send} disabled={sending || !text.trim()}>
          {sending ? '…' : 'Отправить'}
        </button>
      </div>
    </div>
  )
}
