// src/components/auth/ChangePasswordModal.tsx

import { useState } from 'react'
import { Modal } from '../base/Modal.js'
import styles from './AuthScreen.module.css'

interface ChangePasswordModalProps {
  isOpen: boolean
  onClose: () => void
}

export function ChangePasswordModal({ isOpen, onClose }: ChangePasswordModalProps) {
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSuccess('')

    if (newPassword !== confirmPassword) {
      setError('Новые пароли не совпадают')
      return
    }
    if (newPassword.length < 8) {
      setError('Новый пароль должен быть не менее 8 символов')
      return
    }

    setIsLoading(true)

    const formData = new URLSearchParams()
    formData.append('old_password', oldPassword)
    formData.append('new_password', newPassword)

    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formData
      })

      const data = await res.json()

      if (res.ok) {
        setSuccess('Пароль успешно изменен!')
        setOldPassword('')
        setNewPassword('')
        setConfirmPassword('')
        setTimeout(() => onClose(), 2000)
      } else {
        setError(data.detail || 'Ошибка смены пароля')
      }
    } catch {
      setError('Ошибка сети. Попробуйте позже.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Modal title="Смена пароля" onClose={onClose} closable>
      <div style={{ padding: '0 24px 24px 24px' }}>
        {error && <div className={styles.error}>{error}</div>}
        {success && <div className={styles.success}>{success}</div>}

        <form onSubmit={handleSubmit} className={styles.form}>
          <input 
            type="password" 
            placeholder="Текущий пароль" 
            value={oldPassword}
            onChange={e => setOldPassword(e.target.value)}
            required 
            className={styles.input}
          />
          <input 
            type="password" 
            placeholder="Новый пароль" 
            value={newPassword}
            onChange={e => setNewPassword(e.target.value)}
            required 
            className={styles.input}
            minLength={8}
          />
          <input 
            type="password" 
            placeholder="Повторите новый пароль" 
            value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)}
            required 
            className={styles.input}
            minLength={8}
          />
          <button type="submit" disabled={isLoading} className={styles.submitBtn}>
            {isLoading ? 'Сохранение...' : 'Сменить пароль'}
          </button>
        </form>
      </div>
    </Modal>
  )
}