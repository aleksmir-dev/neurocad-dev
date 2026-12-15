// src/components/admin/AdminModal.tsx

import { useState, useEffect } from 'react'
import { Modal } from '../base/Modal.js'
import { Button } from '../base/Button.js'
import styles from './AdminModal.module.css'
import { ChangePasswordModal } from '../auth/ChangePasswordModal.js'

interface AdminModalProps {
  isOpen: boolean
  onClose: () => void
}

export function AdminModal({ isOpen, onClose }: AdminModalProps) {
  const [activeTab, setActiveTab] = useState('users')
  // форма письма клиенту
  const [mailTo, setMailTo] = useState<{ id: number; email: string } | null>(null)
  const [mailSubject, setMailSubject] = useState('')
  const [mailText, setMailText] = useState('')
  const [mailMsg, setMailMsg] = useState('')
  const [mailBusy, setMailBusy] = useState(false)
  const sendMail = async () => {
    if (!mailTo || !mailSubject.trim() || !mailText.trim()) {
      setMailMsg('Заполните тему и текст')
      return
    }
    setMailBusy(true)
    setMailMsg('')
    try {
      const res = await fetch(`/api/admin/crm/clients/${mailTo.id}/email`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject: mailSubject, text: mailText }),
      })
      const d = await res.json().catch(() => ({}))
      if (res.ok) {
        setMailMsg(d.message || 'Письмо отправлено')
        setMailSubject('')
        setMailText('')
      } else {
        setMailMsg(d.detail || 'Не удалось отправить')
      }
    } catch {
      setMailMsg('Ошибка сети')
    } finally {
      setMailBusy(false)
    }
  }
  const [users, setUsers] = useState<any[]>([])
  const [keys, setKeys] = useState<any[]>([])
  const [isGenerating, setIsGenerating] = useState(false)

  const [apiKey, setApiKey] = useState('')
  const [apiStatus, setApiStatus] = useState('')

  const [smtpHost, setSmtpHost] = useState('')
  const [smtpPort, setSmtpPort] = useState('465')
  const [smtpUser, setSmtpUser] = useState('')
  const [smtpPass, setSmtpPass] = useState('')
  const [smtpFrom, setSmtpFrom] = useState('')
  const [smtpStatus, setSmtpStatus] = useState('')

  const [isChangePassOpen, setIsChangePassOpen] = useState(false)

  useEffect(() => {
    if (!isOpen) return

    if (activeTab === 'users') {
      fetch('/api/admin/users').then(r => r.json()).then(d => setUsers(d)).catch(() => {})
    } else if (activeTab === 'keys') {
      fetch('/api/admin/promos').then(r => r.json()).then(d => setKeys(d)).catch(() => {})
    } else if (activeTab === 'settings') {
      fetch('/api/settings/smtp')
        .then(r => r.json())
        .then(d => {
          setSmtpHost(d.smtp_host || '')
          setSmtpPort(String(d.smtp_port || 465))
          setSmtpUser(d.smtp_user || '')
          setSmtpFrom(d.smtp_from || '')
        })
        .catch(() => {})
    }
  }, [isOpen, activeTab])

  if (!isOpen) return null

  const handleGenerate = async () => {
    setIsGenerating(true)
    try {
      const res = await fetch('/api/admin/promos/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: 5, days: 30 })
      })
      if (res.ok) {
        const updated = await fetch('/api/admin/promos').then(r => r.json())
        setKeys(updated)
      }
    } finally {
      setIsGenerating(false)
    }
  }

  const handleSaveApiKey = async () => {
    if (!apiKey) return
    setApiStatus('Сохранение...')
    try {
      const res = await fetch('/api/admin/api-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: apiKey })
      })
      if (res.ok) {
        setApiStatus('✅ Ключ успешно обновлен')
        setApiKey('')
      } else {
        setApiStatus('❌ Ошибка сохранения')
      }
    } catch {
      setApiStatus('❌ Ошибка сети')
    }
  }

  const handleSaveSmtp = async () => {
    setSmtpStatus('Сохранение...')
    try {
      const res = await fetch('/api/settings/smtp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          smtp_host: smtpHost,
          smtp_port: Number(smtpPort),
          smtp_user: smtpUser,
          smtp_pass: smtpPass,
          smtp_from: smtpFrom,
        }),
      })
      if (res.ok) {
        setSmtpStatus('✅ Настройки сохранены')
        setSmtpPass('')
      } else {
        setSmtpStatus('❌ Ошибка сохранения')
      }
    } catch {
      setSmtpStatus('❌ Ошибка сети')
    }
  }

  const handleTestSmtp = async () => {
    setSmtpStatus('Проверка...')
    try {
      const res = await fetch('/api/settings/smtp/test', { method: 'POST' })
      const data = await res.json()
      if (data.ok) {
        setSmtpStatus(`✅ ${data.message}`)
      } else {
        setSmtpStatus(`❌ ${data.error || 'Ошибка'}`)
      }
    } catch {
      setSmtpStatus('❌ Ошибка сети')
    }
  }

  return (
    <Modal title="Админ-панель" onClose={onClose} className={styles.wideModal}>
      {/* Своя кнопка закрытия на случай, если в Modal она перекрыта */}
      <button
        onClick={onClose}
        style={{ position: 'absolute', top: 16, right: 16, background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#888', zIndex: 100 }}
      >
        ×
      </button>

      {/* Новая админка: полноценная страница со всеми разделами
          (платежи, расходы токенов, интеграции). Эта модалка — простая,
          оставлена для быстрых действий. */}
      <div
        style={{
          display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
          margin: '0 24px 12px', padding: '12px 16px',
          background: 'var(--aai-accent-soft, #eef1fe)', borderRadius: 12,
        }}
      >
        <div style={{ flex: 1, minWidth: 220, fontSize: 13, lineHeight: 1.5 }}>
          <b>Расходы на токены, платежи и интеграции</b> — в полной админке
        </div>
        <a
          href="/admin"
          style={{
            padding: '9px 16px', borderRadius: 9, background: 'var(--aai-accent, #3b5bdb)',
            color: '#fff', textDecoration: 'none', fontSize: 13, fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          Открыть админку →
        </a>
      </div>

      <div className={styles.container}>
        <div className={styles.tabs}>
          <button className={`${styles.tabBtn} ${activeTab === 'users' ? styles.activeTab : ''}`} onClick={() => setActiveTab('users')}>Пользователи</button>
          <button className={`${styles.tabBtn} ${activeTab === 'keys' ? styles.activeTab : ''}`} onClick={() => setActiveTab('keys')}>Ключи активации</button>
          <button className={`${styles.tabBtn} ${activeTab === 'settings' ? styles.activeTab : ''}`} onClick={() => setActiveTab('settings')}>Настройки</button>
          <button className={`${styles.tabBtn} ${activeTab === 'security' ? styles.activeTab : ''}`} onClick={() => setActiveTab('security')}>Безопасность</button>
        </div>

        <div className={styles.content}>
          {activeTab === 'users' && (
            <div>
              <h3 className={styles.sectionTitle}>Список пользователей</h3>
              <div className={styles.tableWrapper}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Email</th>
                      <th>Статус</th>
                      <th>Подписка до</th>
                      <th style={{ width: 56, textAlign: 'center' }}>Письмо</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map(u => (
                      <tr key={u.id}>
                        <td>{u.email}</td>
                        <td><span className={u.plan === 'pro' ? styles.badgePro : styles.badgeFree}>{u.plan.toUpperCase()}</span></td>
                        <td>{u.pro_until || '-'}</td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            title={`Написать письмо на ${u.email}`}
                            onClick={() => {
                              setMailTo({ id: u.id, email: u.email })
                              setMailSubject('')
                              setMailText('')
                              setMailMsg('')
                            }}
                            style={{
                              border: '1px solid #e5e5e5', background: '#fff',
                              borderRadius: 8, padding: '4px 9px', cursor: 'pointer',
                              fontSize: 15, lineHeight: 1,
                            }}
                          >
                            ✉️
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'keys' && (
            <div>
              <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px'}}>
                <h3 className={styles.sectionTitle} style={{margin: 0}}>Ключи активации</h3>
                <Button variant="primary" onClick={handleGenerate} disabled={isGenerating}>
                  {isGenerating ? 'Генерация...' : 'Сгенерировать 5 ключей'}
                </Button>
              </div>
              <p className={styles.hint} style={{marginBottom: '16px'}}>Сгенерированные ключи автоматически сохраняются в базе. Загрузите их в Digiseller.</p>
              <div className={styles.tableWrapper}>
                <table className={styles.table}>
                  <thead>
                    <tr><th>Ключ</th><th>Статус</th><th>Активировал</th></tr>
                  </thead>
                  <tbody>
                    {keys.map(p => (
                      <tr key={p.id}>
                        <td><code>{p.code}</code></td>
                        <td>{!p.is_used ? <span className={styles.badgeSale}>На продаже</span> : <span className={styles.badgeUsed}>Использован</span>}</td>
                        <td>{p.used_by || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'settings' && (
            <div>
              <h3 className={styles.sectionTitle}>API Ключ DeepSeek</h3>
              <div style={{display: 'flex', gap: '8px'}}>
                <input type="password" placeholder="Введите новый ключ sk-..." className={styles.input} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
                <Button variant="primary" onClick={handleSaveApiKey}>Сохранить</Button>
              </div>
              {apiStatus && <p className={styles.hint} style={{marginTop: '8px'}}>{apiStatus}</p>}

              <h3 className={styles.sectionTitle} style={{marginTop: '32px'}}>SMTP Настройки</h3>
              <input type="text" placeholder="smtp.beget.com" className={styles.input} value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} />
              <input type="number" placeholder="465" className={styles.input} style={{marginTop: '8px'}} value={smtpPort} onChange={(e) => setSmtpPort(e.target.value)} />
              <input type="email" placeholder="noreply@assistent-ai.ru" className={styles.input} style={{marginTop: '8px'}} value={smtpUser} onChange={(e) => setSmtpUser(e.target.value)} />
              <input type="password" placeholder="Пароль от почты (не сохраняется в открытом виде)" className={styles.input} style={{marginTop: '8px'}} value={smtpPass} onChange={(e) => setSmtpPass(e.target.value)} />
              <input type="email" placeholder="Email отправителя (From)" className={styles.input} style={{marginTop: '8px'}} value={smtpFrom} onChange={(e) => setSmtpFrom(e.target.value)} />
              <div style={{ marginTop: '16px', display: 'flex', gap: '8px' }}>
                <Button variant="primary" onClick={handleSaveSmtp}>Сохранить SMTP</Button>
                <Button variant="outlined" onClick={handleTestSmtp}>Проверить SMTP</Button>
              </div>
              {smtpStatus && <p className={styles.hint} style={{marginTop: '8px'}}>{smtpStatus}</p>}
            </div>
          )}

          {activeTab === 'security' && (
            <div>
              <h3 className={styles.sectionTitle}>Безопасность аккаунта</h3>
              <p className={styles.hint} style={{marginBottom: '16px'}}>Рекомендуем менять пароль раз в несколько месяцев.</p>
              <Button variant="primary" onClick={() => setIsChangePassOpen(true)}>Сменить пароль</Button>
            </div>
          )}
        </div>
      </div>

      <ChangePasswordModal isOpen={isChangePassOpen} onClose={() => setIsChangePassOpen(false)} />

      {/* Форма письма клиенту */}
      {mailTo ? (
        <div
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 1000, padding: 16,
          }}
          onClick={() => !mailBusy && setMailTo(null)}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: '#fff', borderRadius: 14, width: 'min(520px, 100%)',
              padding: 22, boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
            }}
          >
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>
              Письмо клиенту
            </div>
            <div style={{ fontSize: 13, color: '#666', marginBottom: 16 }}>
              Получатель: <b>{mailTo.email}</b>
            </div>

            <input
              placeholder="Тема письма"
              value={mailSubject}
              onChange={e => setMailSubject(e.target.value)}
              style={{
                width: '100%', boxSizing: 'border-box', padding: '10px 12px',
                border: '1px solid #e0e3e8', borderRadius: 8, fontSize: 14,
                marginBottom: 10, outline: 'none',
              }}
            />
            <textarea
              placeholder="Текст письма…"
              value={mailText}
              onChange={e => setMailText(e.target.value)}
              rows={7}
              style={{
                width: '100%', boxSizing: 'border-box', padding: '10px 12px',
                border: '1px solid #e0e3e8', borderRadius: 8, fontSize: 14,
                resize: 'vertical', outline: 'none', fontFamily: 'inherit',
              }}
            />

            {mailMsg ? (
              <div style={{ marginTop: 10, fontSize: 13, color: '#3b5bdb' }}>
                {mailMsg}
              </div>
            ) : null}

            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button
                type="button"
                onClick={sendMail}
                disabled={mailBusy}
                style={{
                  flex: 1, padding: '11px 18px', borderRadius: 9, border: 'none',
                  background: '#3b5bdb', color: '#fff', fontSize: 14,
                  fontWeight: 600, cursor: mailBusy ? 'not-allowed' : 'pointer',
                  opacity: mailBusy ? 0.6 : 1,
                }}
              >
                {mailBusy ? 'Отправляю…' : 'Отправить'}
              </button>
              <button
                type="button"
                onClick={() => setMailTo(null)}
                disabled={mailBusy}
                style={{
                  padding: '11px 18px', borderRadius: 9, border: '1px solid #e0e3e8',
                  background: '#fff', fontSize: 14, cursor: 'pointer',
                }}
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  )
}