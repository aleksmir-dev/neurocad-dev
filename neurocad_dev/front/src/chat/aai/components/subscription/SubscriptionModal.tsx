// src/components/subscription/SubscriptionModal.tsx

import { useState, useEffect } from 'react'
import { reachGoal } from '../../utils/metrika.js'
import styles from './SubscriptionModal.module.css'

interface SubscriptionModalProps {
  isOpen: boolean
  onClose: () => void
}

export function SubscriptionModal({ isOpen, onClose }: SubscriptionModalProps) {
  const [promoCode, setPromoCode] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  // Способы оплаты берутся из настроек админки: если подключена ЮKassa —
  // кнопка ведёт на страницу оплаты ЮKassa, если ничего не настроено —
  // показываем текущую ссылку oplata.info.
  const [methods, setMethods] = useState<{ provider: string; title: string }[]>([])
  const [payMsg, setPayMsg] = useState('')
  const [payBusy, setPayBusy] = useState('')
  const [autoRenew, setAutoRenew] = useState(false)
  const [balance, setBalance] = useState(0)
  const [customSum, setCustomSum] = useState('')

  // Окно было длиннее экрана: тарифы, пополнение и ключ в одну колонку
  // не влезали. Вкладки показывают по одному блоку за раз.
  const [tab, setTab] = useState<'plans' | 'topup' | 'key' | 'tokens'>('plans')

  // Состояние для текущего тарифа
  const [userStatus, setUserStatus] = useState<{ plan: string; pro_until: string | null } | null>(null)

  // Close on Escape key and lock body scroll
  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    document.body.style.overflow = 'hidden'

    // Загружаем статус пользователя при открытии модалки
    fetch('/api/me/status')
      .then(res => res.json())
      .then(data => setUserStatus(data))
      .catch(() => {})

    fetch('/api/wallet/settings')
      .then(r => r.json())
      .then(d => {
        setAutoRenew(!!d.auto_renew)
        setBalance(Number(d.balance_rub) || 0)
      })
      .catch(() => {})

    fetch('/api/payments/config')
      .then(r => r.json())
      .then(d => setMethods(Array.isArray(d.methods) ? d.methods : []))
      .catch(() => setMethods([]))

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = ''
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  const toggleAutoRenew = async (next: boolean) => {
    setAutoRenew(next)
    try {
      await fetch('/api/wallet/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ auto_renew: next }),
      })
    } catch {
      setAutoRenew(!next)
    }
  }

  const topUp = async (amount: number) => {
    setPayBusy('topup')
    setPayMsg('')
    try {
      const res = await fetch('/api/payments/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'yookassa', purpose: 'topup', amount }),
      })
      const data = await res.json()
      if (data.pay_url) {
        reachGoal('payment')
        window.open(data.pay_url, '_blank', 'noopener')
        setPayMsg(`Открыли оплату на ${amount} ₽ — после оплаты счёт пополнится.`)
      } else {
        setPayMsg(data.detail || 'Не удалось создать платёж')
      }
    } catch {
      setPayMsg('Ошибка сети — попробуйте ещё раз')
    } finally {
      setPayBusy('')
    }
  }

  const startPayment = async (provider: string) => {
    setPayBusy(provider)
    setPayMsg('')
    try {
      const res = await fetch('/api/payments/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setPayMsg(data.detail || 'Не удалось создать платёж')
        return
      }
      if (data.pay_url) {
        reachGoal('topup')
        window.location.href = data.pay_url
        return
      }
      setPayMsg(
        data.warning ||
          'Заявка создана. После оплаты Pro включится автоматически — если этого не произошло, напишите нам.',
      )
    } catch {
      setPayMsg('Ошибка сети. Попробуйте ещё раз.')
    } finally {
      setPayBusy('')
    }
  }

  const handleActivate = async () => {
    setError('')
    setSuccess('')

    if (!promoCode.trim()) {
      setError('Введите ключ активации')
      return
    }

    setIsLoading(true)

    try {
      const res = await fetch('/api/billing/promo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: promoCode }),
      })

      const data = await res.json()

      if (res.ok) {
        setSuccess('Подписка Pro успешно активирована!')
        setPromoCode('')
        fetch('/api/me/status').then(r => r.json()).then(d => setUserStatus(d))
        setTimeout(() => {
          onClose()
          window.location.reload()
        }, 2000)
      } else {
        setError(data.detail || 'Ошибка активации')
      }
    } catch (e) {
      setError('Ошибка сети. Попробуйте позже.')
    } finally {
      setIsLoading(false)
    }
  }

  const isPro = userStatus?.plan === 'pro'

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>

        <div className={styles.header}>
          <h2 className={styles.title}>Тарифы</h2>
          <button className={styles.closeBtn} onClick={onClose}>×</button>
        </div>

        <div className={styles.tabs} role="tablist">
          {([
            ['plans', 'Тарифы'],
            ['topup', 'Пополнение'],
            ['key', 'Ключ активации'],
            ['tokens', 'Токены'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              className={`${styles.tab} ${tab === id ? styles.tabActive : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={styles.tabBody}>
        {tab === 'plans' && <div className={styles.plans}>
          {/* Free plan */}
          <div className={styles.planCard}>
            <h3 className={styles.planTitle}>Бесплатный</h3>
            <p className={styles.planPrice}>0 ₽ / мес</p>
            <ul className={styles.planFeatures}>
              <li>5 сообщений в день</li>
              <li>Без отправки картинок</li>
              <li>Без голосового ввода</li>
            </ul>
            <button className={styles.btnSecondary} disabled>
              {isPro ? 'Не активен' : 'Текущий тариф'}
            </button>
          </div>

          {/* Pro plan */}
          <div className={`${styles.planCard} ${styles.planCardPro}`}>
            <div className={styles.proBadge}>Рекомендуем</div>
            <h3 className={styles.planTitle}>Pro</h3>
            <p className={styles.planPrice}>500 ₽ / мес</p>
            <ul className={styles.planFeatures}>
              <li><b>400 млн токенов в месяц</b> без суточных ограничений</li>
              <li>Отправка картинок и генерация изображений</li>
              <li>Голосовой ввод и транскрибация</li>
              <li>Поиск в интернете</li>
            </ul>
            {isPro ? (
              <>
                <button className={styles.btnSecondary} disabled>
                  Активен до {new Date(userStatus.pro_until!).toLocaleDateString('ru-RU')}
                </button>

                {/* Продление: дни добавляются к текущему сроку */}
                {methods.filter(m => m.provider !== 'manual').map(m => (
                  <button
                    key={m.provider}
                    className={styles.btnPrimary}
                    onClick={() => startPayment(m.provider)}
                    disabled={!!payBusy}
                    style={{ marginTop: '12px', width: '100%' }}
                  >
                    {payBusy === m.provider
                      ? 'Готовим оплату…'
                      : 'Продлить на 30 дней — 500 ₽'}
                  </button>
                ))}
                <p style={{ fontSize: 12, color: '#8a8f99', margin: '8px 0 0', lineHeight: 1.45 }}>
                  Новые 30 дней добавятся к текущему сроку.
                </p>
                {payMsg ? <p className={styles.successText}>{payMsg}</p> : null}
              </>
            ) : (
              <>
                {methods.filter(m => m.provider !== 'manual').map(m => (
                  <button
                    key={m.provider}
                    className={styles.btnPrimary}
                    onClick={() => startPayment(m.provider)}
                    disabled={!!payBusy}
                    style={{ marginTop: '16px', width: '100%' }}
                  >
                    {payBusy === m.provider ? 'Готовим оплату…' : `Оплатить — ${m.title}`}
                  </button>
                ))}
                {methods.some(m => m.provider !== 'manual') ? null : (
                  <button
                    className={styles.btnPrimary}
                    onClick={() =>
                      window.open(
                        'https://oplata.info/asp2/payment.asp?id_d=6432794&id_po=0&curr=SMS&lang=ru-RU',
                        '_blank'
                      )
                    }
                    style={{ marginTop: '16px' }}
                  >
                    Оплатить
                  </button>
                )}
                {payMsg ? <p className={styles.successText}>{payMsg}</p> : null}
              </>
            )}
          </div>
        </div>}


        {tab === 'topup' && (
        <div className={styles.pane}>
          <h4 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 6px' }}>
            Пополнить личный счёт
          </h4>
          <p style={{ fontSize: 12, color: '#8a8f99', margin: '0 0 10px', lineHeight: 1.5 }}>
            Когда лимит токенов закончится, 500 ₽ спишутся со счёта
            автоматически — тариф продлится на 30 дней без простоя.
          </p>
          <p style={{ fontSize: 13, margin: '0 0 10px' }}>
            На счёте: <b>{balance.toFixed(0)} ₽</b>
          </p>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8,
                          fontSize: 13, margin: '0 0 12px', cursor: 'pointer',
                          lineHeight: 1.45 }}>
            <input
              type="checkbox"
              checked={autoRenew}
              onChange={e => toggleAutoRenew(e.target.checked)}
              style={{ marginTop: 2, width: 16, height: 16, flexShrink: 0 }}
            />
            <span>
              Продлевать автоматически и присылать уведомление
              о списании на почту
            </span>
          </label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {[500, 1000, 2000].map(sum => (
              <button
                key={sum}
                className={styles.btnSecondary}
                onClick={() => topUp(sum)}
                disabled={!!payBusy}
                style={{ flex: '1 1 90px' }}
              >
                {payBusy === 'topup' ? '…' : `${sum} ₽`}
              </button>
            ))}
          </div>

          {/* Произвольная сумма — для проверок и мелких пополнений */}
          <div style={{ marginTop: 12 }}>
            <input
              type="number"
              min={10}
              max={20000}
              placeholder="Другая сумма, от 10 ₽"
              value={customSum}
              onChange={e => setCustomSum(e.target.value)}
              style={{
                display: 'block', width: '100%',
                padding: '11px 14px', borderRadius: 10,
                border: '1px solid #d6dbe6', fontSize: 14,
                fontFamily: 'inherit', boxSizing: 'border-box',
              }}
            />
            <button
              className={styles.btnPrimary}
              onClick={() => {
                const n = Math.floor(Number(customSum))
                if (n >= 10 && n <= 20000) topUp(n)
                else setPayMsg('Введите сумму от 10 до 20 000 ₽')
              }}
              disabled={!!payBusy}
              style={{ width: '100%', marginTop: 8 }}
            >
              {payBusy === 'topup' ? 'Готовим оплату…' : 'Пополнить на эту сумму'}
            </button>
          </div>
        </div>
        )}

        {tab === 'tokens' && (
          <div className={styles.pane}>
            <h3 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 14px' }}>
              Как считаются токены
            </h3>

            <p style={{ fontSize: 16, lineHeight: 1.65, margin: '0 0 14px' }}>
              <b>400 млн токенов — примерно 1 700 сообщений</b> в длинном
              диалоге с историей.
            </p>

            <p style={{ fontSize: 16, lineHeight: 1.65, margin: '0 0 14px' }}>
              Голосовые сообщения, анализ картинок и поиск в интернете
              расходуют <b>тот же лимит</b>. Отдельной платы за них нет.
            </p>

            <p style={{ fontSize: 16, lineHeight: 1.65, margin: '0 0 14px' }}>
              Лимит <b>месячный</b>: он обнуляется через 30 дней от даты
              оплаты. Подписка при этом продолжает действовать до
              указанного срока.
            </p>

            <p style={{ fontSize: 16, lineHeight: 1.65, margin: 0 }}>
              Если лимит закончится раньше — можно пополнить личный счёт,
              и тариф продлится автоматически без простоя.
            </p>
          </div>
        )}

        {tab === 'key' && (
        <div className={styles.activation}>
          <h4 className={styles.activationTitle}>Уже есть ключ активации?</h4>
          <div className={styles.promoRow}>
            <input
              type="text"
              placeholder="PRO-XXXX-XXXX"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              className={styles.promoInput}
              disabled={isLoading}
            />
            <button className={styles.btnSecondary} onClick={handleActivate} disabled={isLoading}>
              {isLoading ? '...' : 'Активировать'}
            </button>
          </div>
          {error && <p className={styles.errorText}>{error}</p>}
          {success && <p className={styles.successText}>{success}</p>}
        </div>
        )}
        </div>

      </div>
    </div>
  )
}