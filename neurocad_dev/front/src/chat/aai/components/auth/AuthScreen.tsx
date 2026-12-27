// src/components/auth/AuthScreen.tsx

import { useState, useEffect } from 'react'
import { reachGoal } from '../../utils/metrika.js'
import styles from './AuthScreen.module.css'
import { IconSpark, IconImage, IconVoice, IconArrowDown } from '../admin/ui/icons.js'

interface AuthScreenProps {
  onLoginSuccess: () => void
  onNavigate: (path: string) => void
  initialMode?: 'login' | 'register'
}

// Обфускация email от спам-ботов (RTL + bidi-override)
function ObfuscatedEmail() {
  return (
    <a
      href="#"
      onClick={(e) => {
        e.preventDefault()
        window.open('https://max.ru/join/iM3e-0BfoBRfHKf1az-yWh4ghqS4zDE6qLGH1StIjRA', '_blank', 'noopener')
      }}
      style={{ color: '#4a6ee0', textDecoration: 'none' }}
      aria-label="Написать в группу MAX"
    >
      <span style={{ direction: 'rtl', unicodeBidi: 'bidi-override' }}>
        ur.ia-tnetsissa@nimda
      </span>
    </a>
  )
}

export function AuthScreen({ onLoginSuccess, onNavigate, initialMode = 'login' }: AuthScreenProps) {
    // Вход через внешние сервисы (Яндекс и др.). Нужен, потому что
    // часть писем с подтверждением не доходит до пользователей Mail.ru.
      // Вход через MAX: бот подтверждает, сайт опрашивает статус
    const [maxModal, setMaxModal] = useState<{ url: string; code: string } | null>(null)
    const [maxMsg, setMaxMsg] = useState('')

    const startMaxLogin = async () => {
      setMaxMsg('')
      try {
        const r = await fetch('/api/max/login-start', { method: 'POST', credentials: 'same-origin' })
        const d = await r.json().catch(() => ({}))
        if (!r.ok || !d.url) {
          setMaxMsg(d.detail || 'Вход через MAX недоступен')
          return
        }
        setMaxModal({ url: d.url, code: d.code })
        window.open(d.url, '_blank')
      } catch {
        setMaxMsg('Ошибка сети')
      }
    }

    // опрос статуса, пока окно открыто
    useEffect(() => {
      if (!maxModal) return
      const timer = setInterval(async () => {
        try {
          const r = await fetch(
            `/api/max/login-check?code=${encodeURIComponent(maxModal.code)}`,
            { credentials: 'same-origin' },
          )
          const d = await r.json().catch(() => ({}))
          if (d.status === 'ok') {
            clearInterval(timer)
            window.location.href = '/'
          }
        } catch {
          /* пробуем снова */
        }
      }, 2000)
      return () => clearInterval(timer)
    }, [maxModal])

  const [oauthProviders, setOauthProviders] = useState<{ provider: string; url: string }[]>([])
    useEffect(() => {
      fetch('/api/auth/oauth/available')
        .then(r => (r.ok ? r.json() : { providers: [] }))
        .then(d => setOauthProviders(d.providers || []))
        .catch(() => setOauthProviders([]))
    }, [])

  const [mode, setMode] = useState<'login' | 'register'>(initialMode)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [captchaAnswer, setCaptchaAnswer] = useState('')
  const [captchaQuestion, setCaptchaQuestion] = useState('')
  const [agree, setAgree] = useState(false)

  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  // Сообщение о неудачном входе через соцсети — иначе окно просто «моргает»
  useEffect(() => {
    const flag = new URLSearchParams(window.location.search).get('oauth')
    if (!flag) return
    const map: Record<string, string> = {
      blocked: 'Аккаунт заблокирован. Напишите в поддержку.',
      deleted: 'Аккаунт удалён. Зарегистрируйтесь заново.',
      error: 'Не удалось войти через соцсеть. Попробуйте ещё раз.',
      profile: 'Провайдер не передал профиль. Попробуйте другой способ.',
    }
    setError(map[flag] || 'Вход через соцсеть не удался.')
    // убираем флаг из адреса, чтобы не висел после перезагрузки
    const url = new URL(window.location.href)
    url.searchParams.delete('oauth')
    window.history.replaceState({}, '', url.pathname + url.search)
  }, [])

  useEffect(() => {
    if (mode === 'register') {
      fetch('/api/captcha')
        .then(res => res.json())
        .then(data => setCaptchaQuestion(data.question))
        .catch(() => setError('Ошибка загрузки капчи'))
    }
  }, [mode])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSuccess('')

    if (mode === 'register' && !agree) {
      setError('Необходимо согласие с правилами и политикой')
      return
    }

    setIsLoading(true)

    const endpoint = mode === 'login' ? '/auth/custom-login' : '/auth/custom-register'
    const formData = new URLSearchParams()

    if (mode === 'login') {
      formData.append('username', email)
      formData.append('password', password)
    } else {
      formData.append('email', email)
      formData.append('password', password)
      formData.append('captcha_answer', captchaAnswer)
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formData,
      })

      const data = await res.json()

      if (res.ok) {
        if (mode === 'login') {
          reachGoal('login')
          onLoginSuccess()
        } else {
          reachGoal('register')
          setSuccess('Регистрация успешна! Проверьте почту для подтверждения.')
          setMode('login')
        }
      } else {
        setError(data.detail || 'Ошибка авторизации')
        if (mode === 'register') {
          fetch('/api/captcha').then(r => r.json()).then(d => setCaptchaQuestion(d.question))
        }
      }
    } catch (err) {
      setError('Ошибка сети. Попробуйте позже.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className={styles.pageWrapper}>

      {/* ЛЕВАЯ ЧАСТЬ: Описание сервиса */}
      <div className={styles.heroSection}>
        <button type="button" className={styles.backHome} onClick={() => onNavigate('/')}>
          <IconArrowDown size={14} className={styles.backIcon} /> На главную
        </button>
        <h1 className={styles.heroTitle}>Ассистент</h1>
        <p className={styles.heroSubtitle}>
          DeepSeek без суточных лимитов: голос, картинки и файлы — в одном окне.
          5 сообщений бесплатно каждый день.
          <br />
          <b>Регистрация бесплатна.</b> Банковская карта не нужна —
          она понадобится только если захотите подписку Pro.
        </p>

        <ul className={styles.featureList}>
          <li>
            <span className={styles.featureIcon}><IconSpark size={20} /></span>
            <div>
              <strong>Умные диалоги</strong>
              <p>Задавайте любые вопросы и получайте развернутые ответы.</p>
            </div>
          </li>
          <li>
            <span className={styles.featureIcon}><IconImage size={20} /></span>
            <div>
              <strong>Анализ файлов</strong>
              <p>Отправляйте картинки и документы для их обработки.</p>
            </div>
          </li>
          <li>
            <span className={styles.featureIcon}><IconVoice size={20} /></span>
            <div>
              <strong>Голосовой ввод</strong>
              <p>Общайтесь с ассистентом голосом — он вас поймет.</p>
            </div>
          </li>
        </ul>
      </div>

      {/* ПРАВАЯ ЧАСТЬ: Форма входа */}
      <div className={styles.formSection}>
        <div className={styles.card}>
          <div className={styles.tabs}>
            <button
              className={`${styles.tab} ${mode === 'login' ? styles.active : ''}`}
              onClick={() => setMode('login')}
            >
              Вход
            </button>
            <button
              className={`${styles.tab} ${mode === 'register' ? styles.active : ''}`}
              onClick={() => setMode('register')}
            >
              Регистрация
            </button>
          </div>

          {error && <div className={styles.error}>{error}</div>}
          {success && <div className={styles.success}>{success}</div>}

          <form onSubmit={handleSubmit} className={styles.form}>
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              className={styles.input}
              autoComplete="email"
            />
            <input
              type="password"
              placeholder="Пароль"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              className={styles.input}
              minLength={8}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />

            {/* Уточняем заранее: люди боятся, что регистрация = подписка */}
            {mode === 'register' && (
              <p className={styles.freeNote}>
                <b>Регистрация бесплатна.</b> Карта не нужна.
                <br />
                🎁 За подтверждение почты — 3 дня Pro в подарок:
                голос, картинки, поиск и 40 млн токенов.
                <br />
                Карту спросят только при оплате подписки Pro,
                и только если вы этого захотите.
              </p>
            )}

            {mode === 'register' && (
              <>
                <div className={styles.captchaRow}>
                  <span className={styles.captchaQuestion}>{captchaQuestion}</span>
                  <input
                    type="number"
                    placeholder="Ответ"
                    value={captchaAnswer}
                    onChange={e => setCaptchaAnswer(e.target.value)}
                    required
                    className={styles.input}
                  />
                </div>

                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={agree}
                    onChange={e => setAgree(e.target.checked)}
                  />
                  <span>
                    Я согласен с{' '}
                    <button type="button" className={styles.linkBtn} onClick={() => onNavigate('/rules')}>
                      правилами
                    </button>
                    {' '}и{' '}
                    <button type="button" className={styles.linkBtn} onClick={() => onNavigate('/policy')}>
                      политикой конфиденциальности
                    </button>
                  </span>
                </label>
              </>
            )}

            <button type="submit" disabled={isLoading} className={styles.submitBtn}>
              {isLoading ? 'Загрузка...' : (mode === 'login' ? 'Войти' : 'Зарегистрироваться')}
            </button>
          </form>

          {mode === 'login' && (
            <button
              type="button"
              className={styles.forgotLink}
              onClick={() => onNavigate('/forgot')}
            >
              Забыли пароль?
            </button>
          )}

          {/* Вход через внешний сервис — без почты и пароля */}
          {oauthProviders.length > 0 && (
            <div style={{ marginTop: 14, width: '100%' }}>
              <div className={styles.dividerRow} style={{
                display: 'flex', alignItems: 'center', gap: 10,
                color: 'var(--aai-text-3)', fontSize: 13, margin: '4px 0 12px',
              }}>
                <span style={{ flex: 1, height: 1, background: 'var(--aai-border)' }} />
                или
                <span style={{ flex: 1, height: 1, background: 'var(--aai-border)' }} />
              </div>
              {oauthProviders.map(p => (
                <button
                  key={p.provider}
                  type="button"
                  onClick={() => { window.location.href = p.url }}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    gap: 9, width: '100%', padding: '12px 16px', marginBottom: 8,
                    borderRadius: 10, border: '1px solid var(--aai-border)',
                    background: '#fff', fontSize: 15, fontWeight: 500,
                    cursor: 'pointer', fontFamily: 'inherit', color: '#1a1a1a',
                  }}
                >
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    width: 22, height: 22, borderRadius: '50%', background: '#fc3f1d',
                    color: '#fff', fontSize: 13, fontWeight: 700, lineHeight: 1,
                  }}>Я</span>
                  Войти через Яндекс
                </button>
              ))}
            </div>
          )}

          {/* Вход через MAX — мессенджер, не требует пароля */}
          <div style={{ marginTop: oauthProviders.length ? 0 : 14, width: '100%' }}>
            <button
              type="button"
              onClick={startMaxLogin}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                gap: 9, width: '100%', padding: '12px 16px', marginTop: 8,
                borderRadius: 10, border: '1px solid var(--aai-border)',
                background: '#fff', fontSize: 15, fontWeight: 500,
                cursor: 'pointer', fontFamily: 'inherit', color: '#1a1a1a',
              }}
            >
              <span style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 22, height: 22, borderRadius: 6, background: '#4C6EF5',
                color: '#fff', fontSize: 11, fontWeight: 700,
              }}>M</span>
              Войти через MAX
            </button>
            {maxMsg ? (
              <div className="aai-small" style={{ color: '#c0392b', marginTop: 6 }}>{maxMsg}</div>
            ) : null}
          </div>

          {/* FOOTER — требования РКН/152-ФЗ */}
          <div className={styles.footer}>
            <div className={styles.footerLinks}>
              <button
                type="button"
                className={styles.footerLink}
                onClick={() => onNavigate('/policy')}
              >
                Политика конфиденциальности
              </button>
              <span className={styles.footerDot}>·</span>
              <button
                type="button"
                className={styles.footerLink}
                onClick={() => onNavigate('/rules')}
              >
                Правила использования
              </button>
              <span className={styles.footerDot}>·</span>
              <ObfuscatedEmail />
            </div>
            <div className={styles.footerCopy}>
              © 2026 Ассистент. Все права защищены.
            </div>
          </div>
        </div>
      </div>
      {/* Окно ожидания подтверждения в MAX */}
      {maxModal && (
        <div
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 1000, padding: 16,
          }}
        >
          <div style={{
            background: '#fff', borderRadius: 14, padding: 24,
            width: 'min(420px, 100%)', textAlign: 'center',
          }}>
            <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 8 }}>
              Подтвердите вход в MAX
            </div>
            <div style={{ fontSize: 14, color: '#555', lineHeight: 1.6, marginBottom: 16 }}>
              В открывшемся окне мессенджера нажмите «Начать».
              Как только подтвердите — войдёте сюда автоматически.
            </div>
            <a
              href={maxModal.url}
              target="_blank"
              rel="noreferrer"
              style={{
                display: 'inline-block', padding: '10px 18px', borderRadius: 9,
                background: '#4C6EF5', color: '#fff', fontSize: 14,
                fontWeight: 600, textDecoration: 'none', marginBottom: 12,
              }}
            >
              Открыть MAX
            </a>
            <div style={{ fontSize: 12.5, color: '#8a8f99', marginBottom: 12 }}>
              Ждём подтверждения…
            </div>
            <button
              type="button"
              onClick={() => setMaxModal(null)}
              style={{
                border: '1px solid #e0e3e8', background: '#fff', borderRadius: 9,
                padding: '9px 16px', fontSize: 14, cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              Отмена
            </button>
          </div>
        </div>
      )}
    </div>
  )
}