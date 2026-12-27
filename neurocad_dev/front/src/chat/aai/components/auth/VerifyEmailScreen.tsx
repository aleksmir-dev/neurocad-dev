// src/components/auth/VerifyEmailScreen.tsx

import { useEffect, useRef, useState } from 'react'
import styles from './AuthScreen.module.css'

interface VerifyEmailScreenProps {
  onSuccess: () => void
}

type Status = 'loading' | 'success' | 'already' | 'error'

export function VerifyEmailScreen({ onSuccess }: VerifyEmailScreenProps) {
  const [status, setStatus] = useState<Status>('loading')
  const [message, setMessage] = useState('Проверяем ваш email...')
  const didRun = useRef(false)

  useEffect(() => {
    if (didRun.current) return
    didRun.current = true

    const params = new URLSearchParams(window.location.search)
    const token = params.get('token')

    if (!token) {
      setStatus('error')
      setMessage('Токен подтверждения не найден.')
      return
    }

    fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}))
        if (res.ok) {
          setStatus('success')
          setMessage('Email успешно подтверждён!')
          return
        }
        // fastapi-users возвращает 400 с кодом в detail
        const code = typeof data.detail === 'string' ? data.detail : ''
        if (code === 'VERIFY_USER_ALREADY_VERIFIED') {
          setStatus('already')
          setMessage('Email уже был подтверждён ранее.')
        } else if (code === 'VERIFY_USER_BAD_TOKEN') {
          setStatus('error')
          setMessage('Ссылка недействительна или устарела.')
        } else {
          setStatus('error')
          setMessage(code || 'Не удалось подтвердить email.')
        }
      })
      .catch(() => {
        setStatus('error')
        setMessage('Ошибка сети. Попробуйте позже.')
      })
  }, [])

  return (
    <div className={styles.container}>
      <div className={styles.card}>
        <h1 className={styles.logo}>Ассистент</h1>
        <div style={{ textAlign: 'center', padding: '20px 0' }}>
          {status === 'loading' && <p>{message}</p>}

          {(status === 'success' || status === 'already') && (
            <>
              <p
                style={{
                  color: '#065f46',
                  fontSize: '18px',
                  marginBottom: '24px',
                }}
              >
                ✅ {message}
              </p>
              <button
                type="button"
                onClick={onSuccess}
                style={{
                  padding: '10px 24px',
                  background: '#a8d5cf',
                  color: '#1a1a1a',
                  border: 'none',
                  borderRadius: '8px',
                  fontWeight: 500,
                  fontSize: '14px',
                  cursor: 'pointer',
                }}
              >
                Перейти ко входу
              </button>
            </>
          )}

          {status === 'error' && (
            <>
              <p
                style={{
                  color: '#b91c1c',
                  fontSize: '18px',
                  marginBottom: '24px',
                }}
              >
                ❌ {message}
              </p>
              <button
                type="button"
                onClick={onSuccess}
                style={{
                  padding: '10px 24px',
                  background: '#e8eef8',
                  color: '#1a1a1a',
                  border: 'none',
                  borderRadius: '8px',
                  fontWeight: 500,
                  fontSize: '14px',
                  cursor: 'pointer',
                }}
              >
                На главную
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}