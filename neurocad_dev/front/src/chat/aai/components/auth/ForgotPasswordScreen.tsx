// src/components/auth/ForgotPasswordScreen.tsx

import { useState } from 'react'
import styles from './AuthScreen.module.css'

interface Props {
  onNavigate: (path: string) => void
}

/**
 * Запрос ссылки для сброса пароля.
 *
 * Раньше кнопка «Забыли пароль?» сразу вела на форму со сбросом, где нужен
 * token из письма. Без токена человек видел «Неверная ссылка для сброса
 * пароля» и уходил. Теперь сначала форма с email, потом письмо.
 */
export function ForgotPasswordScreen({ onNavigate }: Props) {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      })
      // 202 = принято; даже если адреса нет, не раскрываем это
      if (res.ok || res.status === 202) {
        setSent(true)
      } else {
        setError('Не удалось отправить ссылку. Попробуйте позже.')
      }
    } catch {
      setError('Ошибка сети. Проверьте подключение и повторите.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={styles.pageWrapper}>
      <div className={styles.heroSection}>
        <button type="button" className={styles.backHome} onClick={() => onNavigate('/login')}>
          ← Ко входу
        </button>
        <h1 className={styles.heroTitle}>Восстановление доступа</h1>
        <p className={styles.heroSubtitle}>
          Пришлём ссылку для смены пароля на вашу почту. Ссылка действует
          ограниченное время и работает один раз.
        </p>
      </div>

      <div className={styles.formSection}>
        <div className={styles.card}>
          {sent ? (
            <>
              <h2 style={{ marginTop: 0 }}>Письмо отправлено</h2>
              <p style={{ color: '#666', lineHeight: 1.55 }}>
                Мы отправили ссылку на <b>{email}</b>. Откройте письмо и перейдите
                по ссылке, чтобы задать новый пароль.
              </p>
              <p style={{ color: '#888', fontSize: 13, lineHeight: 1.5 }}>
                Письма нет? Проверьте папку «Спам». Если адрес вводили с опечаткой —
                нажмите «Отправить ещё раз».
              </p>
              <button type="button" className={styles.submitBtn} onClick={() => setSent(false)}>
                Отправить ещё раз
              </button>
              <button
                type="button"
                className={styles.forgotLink}
                onClick={() => onNavigate('/login')}
              >
                Вернуться ко входу
              </button>
            </>
          ) : (
            <>
              {error && <div className={styles.error}>{error}</div>}
              <form onSubmit={submit} className={styles.form}>
                <input
                  type="email"
                  placeholder="Email, указанный при регистрации"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className={styles.input}
                  autoComplete="email"
                />
                <button type="submit" disabled={loading} className={styles.submitBtn}>
                  {loading ? 'Отправляем…' : 'Отправить ссылку'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
