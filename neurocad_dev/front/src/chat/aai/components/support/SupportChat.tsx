// src/components/support/SupportChat.tsx — простой чат техподдержки
//
// Доступен ВСЕМ, включая незарегистрированных: кнопка висит в углу
// страницы входа и лендинга. Без картинок, голоса, поиска — только текст.

import { useEffect, useRef, useState } from 'react'
import styles from './SupportChat.module.css'

interface Msg {
  id: number
  from: 'user' | 'support'
  text: string
  ts: string
  author?: string
}

export function SupportChat() {
  const [open, setOpen] = useState(false)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [role, setRole] = useState<string>('guest')
  const bottom = useRef<HTMLDivElement>(null)

  const load = () => {
    fetch('/api/support/thread', { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        setMsgs(d.messages || [])
        if (d.role) setRole(d.role)
      })
      .catch(() => {})
  }

  useEffect(() => {
    if (!open) return
    load()
  }, [open])

  // Кнопка в меню шапки открывает этот же чат — чтобы не искать
  // плавающую иконку в углу.
  useEffect(() => {
    const openIt = () => setOpen(true)
    window.addEventListener('open-support', openIt)
    return () => window.removeEventListener('open-support', openIt)
  }, [])

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [msgs.length])

  const send = async () => {
    const value = text.trim()
    if (!value || sending) return
    setSending(true)
    try {
      const res = await fetch('/api/support/send', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: value }),
      })
      if (res.ok) {
        setText('')
        load()
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      {open ? (
        <div className={styles.panel}>
          <div className={styles.head}>
            <div style={{ flex: 1 }}>
              <div className={styles.title}>Поддержка</div>
              <div className={styles.sub}>Напишите о проблеме — ответим</div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Закрыть"
              title="Закрыть"
              style={{
                border: 'none', background: 'transparent', cursor: 'pointer',
                fontSize: 22, lineHeight: 1, padding: '2px 6px',
                color: 'inherit', opacity: 0.7, fontFamily: 'inherit',
              }}
            >
              ×
            </button>
          </div>

          <div className={styles.feed}>
            {msgs.length === 0 ? (
              <div className={styles.hint}>
                Здравствуйте! Опишите, что не работает или чего не хватает —
                сообщение сразу уйдёт команде.
              </div>
            ) : (
              msgs.map(m => (
                <div
                  key={m.id}
                  className={`${styles.msg} ${m.from === 'user' ? styles.mine : ''}`}
                >
                  {m.author && role === 'owner' ? (
                    <div className={styles.author}>{m.author}</div>
                  ) : null}
                  <div className={styles.text}>{m.text}</div>
                  <div className={styles.ts}>{m.ts}</div>
                </div>
              ))
            )}
            <div ref={bottom} />
          </div>

          <div className={styles.inputRow}>
            <textarea
              className={styles.input}
              rows={2}
              placeholder="Ваше сообщение…"
              value={text}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send()
                }
              }}
            />
            <button
              className={styles.send}
              onClick={send}
              disabled={sending || !text.trim()}
            >
              {sending ? '…' : '→'}
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}
