// src/components/auth/ResetPasswordScreen.tsx

import { useState } from 'react'
import styles from './AuthScreen.module.css'

interface ResetPasswordScreenProps {
  onSuccess: () => void
}

export function ResetPasswordScreen({ onSuccess }: ResetPasswordScreenProps) {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  const params = new URLSearchParams(window.location.search)
  const token = params.get('token')

  if (!token) {
    return (
      <div className={styles.container}>
        <div className={styles.card}>
          <h1 className={styles.logo}>Ассистент</h1>
          <p style={{ textAlign: 'center', color: '#b91c1c' }}>Неверная ссылка для сброса пароля.</p>
        </div>
      </div>
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSuccess('')

    if (password !== confirmPassword) {
      setError('Пароли не совпадают')
      return
    }
    if (password.length < 8) {
      setError('Пароль должен быть не менее 8 символов')
      return
    }

    setIsLoading(true)

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password })
      })

      if (res.ok) {
        setSuccess('Пароль успешно изменен! Сейчас вы будете перенаправлены на вход.')
        setTimeout(() => onSuccess(), 3000)
      } else {
        const data = await res.json()
        setError(data.detail || 'Ошибка сброса пароля.')
      }
    } catch {
      setError('Ошибка сети. Попробуйте позже.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className={styles.container}>
      <div className={styles.card}>
        <h1 className={styles.logo}>Новый пароль</h1>
        
        {error && <div className={styles.error}>{error}</div>}
        {success && <div className={styles.success}>{success}</div>}

        <form onSubmit={handleSubmit} className={styles.form}>
          <input 
            type="password" 
            placeholder="Новый пароль" 
            value={password}
            onChange={e => setPassword(e.target.value)}
            required 
            className={styles.input}
            minLength={8}
          />
          <input 
            type="password" 
            placeholder="Повторите пароль" 
            value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)}
            required 
            className={styles.input}
            minLength={8}
          />
          <button type="submit" disabled={isLoading} className={styles.submitBtn}>
            {isLoading ? 'Сохранение...' : 'Сохранить новый пароль'}
          </button>
        </form>
      </div>
    </div>
  )
}