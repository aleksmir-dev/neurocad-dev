// src/components/admin/pages/Integrations.tsx — настройки входов, оплаты и чеков

import { useEffect, useMemo, useState } from 'react'
import styles from '../ui/ui.module.css'
import { api } from '../api.js'
import { IconCheck, IconLock, IconLink, IconWallet, IconSpark, IconRefresh } from '../ui/icons.js'

type Field = { name: string; label: string; type: string; required: boolean; hint: string }

type Service = {
  service: string
  title: string
  group: string
  kind: 'oauth' | 'payment' | 'receipt'
  docs: string
  fields: Field[]
  supports: string[]
  is_enabled: boolean
  is_test_mode: boolean
  config: Record<string, string>
  has_secret: boolean
  updated_at: string | null
}

const GROUPS: { key: string; label: string; note: string }[] = [
  { key: 'oauth', label: 'Вход через соцсети', note: 'Больше способов входа — меньше брошенных регистраций' },
  { key: 'payment', label: 'Приём оплаты', note: 'Как клиент платит за Pro — 500 ₽/мес' },
  { key: 'receipt', label: 'Чеки самозанятого', note: 'Автоматическая квитанция после оплаты' },
]

const SUPPORT_LABELS: Record<string, string> = {
  pay_link: 'ссылка на оплату',
  webhook: 'вебхук',
  recurring: 'автосписание',
  sbp: 'СБП',
  qr: 'QR-код',
  status_poll: 'опрос статуса',
  receipt: 'чек',
  promo: 'промокоды',
  auto_receipt: 'авточек',
  email: 'e-mail',
}

export function Integrations() {
  const [services, setServices] = useState<Service[]>([])
  const [loading, setLoading] = useState(true)
  const [group, setGroup] = useState<string>('oauth')
  const [openService, setOpenService] = useState<string | null>(null)
  const [msg, setMsg] = useState('')

  const load = () => {
    setLoading(true)
    api.get<Service[]>('/api/admin/integrations/state')
      .then(setServices)
      .finally(() => setLoading(false))
  }
  useEffect(load, [])

  const byGroup = useMemo(
    () => services.filter(s => s.kind === group),
    [services, group],
  )

  const enabledCount = useMemo(
    () => services.filter(s => s.is_enabled).length,
    [services],
  )

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.pageTitle}>Входы, оплата и чеки</h1>
          <p className={styles.pageSub}>
            Ключи вводятся здесь и хранятся зашифрованными · подключено {enabledCount} из {services.length}
          </p>
        </div>
        <button className="aai-btn aai-btn-ghost" onClick={load}>
          <IconRefresh size={16} /> Обновить
        </button>
      </div>

      {/* Что нужно сделать в первую очередь */}
      <div className={styles.panel} style={{ gap: 10 }}>
        <div className="aai-row" style={{ gap: 10 }}>
          <IconSpark size={17} />
          <b style={{ fontSize: 14 }}>С чего начать</b>
        </div>
        <div className="aai-small aai-muted" style={{ lineHeight: 1.6 }}>
          1) <b>Яндекс</b> — самый быстрый вход для российской аудитории.
          2) <b>ЮKassa</b> — принимает оплату от самозанятых и умеет автосписание.
          3) <b>Мой налог</b> — чтобы чек уходил клиенту сам.
          Для каждого сервиса нужен кабинет у провайдера: ссылка «Документация» ведёт туда.
        </div>
      </div>

      <div className={styles.chips}>
        {GROUPS.map(g => (
          <button
            key={g.key}
            className={`${styles.chip} ${group === g.key ? styles.chipActive : ''}`}
            onClick={() => setGroup(g.key)}
          >
            {g.label}
          </button>
        ))}
      </div>

      {msg ? <div className="aai-badge aai-badge-accent" style={{ alignSelf: 'flex-start' }}>{msg}</div> : null}

      {loading ? (
        <div className="aai-skeleton" style={{ height: 200 }} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="aai-small aai-muted">
            {GROUPS.find(g => g.key === group)?.note}
          </div>
          {byGroup.map(s => (
            <ServiceCard
              key={s.service}
              svc={s}
              open={openService === s.service}
              onToggle={() => setOpenService(openService === s.service ? null : s.service)}
              onSaved={(m) => { setMsg(m); load() }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function ServiceCard({
  svc, open, onToggle, onSaved,
}: {
  svc: Service
  open: boolean
  onToggle: () => void
  onSaved: (m: string) => void
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [enabled, setEnabled] = useState(svc.is_enabled)
  const [testMode, setTestMode] = useState(svc.is_test_mode)
  const [saving, setSaving] = useState(false)
  const [toggling, setToggling] = useState(false)
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    setValues(svc.config || {})
    setEnabled(svc.is_enabled)
    setTestMode(svc.is_test_mode)
  }, [svc.service, svc.is_enabled, svc.is_test_mode])

  const save = async () => {
    setSaving(true)
    setErr('')
    try {
      await api.post(`/api/admin/integrations/${svc.service}`, {
        values,
        is_enabled: enabled,
        is_test_mode: testMode,
      })
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
      onSaved(`Сохранено: ${svc.title}`)
    } catch (e: any) {
      setErr(e.message || 'Не удалось сохранить')
    } finally {
      setSaving(false)
    }
  }

  const clearSecret = async () => {
    if (!confirm('Удалить сохранённый секрет? Его придётся ввести заново.')) return
    await api.post(`/api/admin/integrations/${svc.service}/clear-secret`)
    onSaved('Секрет удалён')
  }

  const statusBadge = svc.is_enabled
    ? <span className="aai-badge aai-badge-pro"><IconCheck size={12} /> включено</span>
    : <span className="aai-badge aai-badge-free">выключено</span>

  return (
    <div className={styles.panel} style={{ padding: 0, overflow: 'hidden' }}>
      <button
        onClick={onToggle}
        style={{
          display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '15px 18px',
          background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit',
          textAlign: 'left', color: 'inherit',
        }}
      >
        <span className={styles.integrationIcon}>
          {svc.kind === 'oauth' ? <IconLink size={17} /> : svc.kind === 'payment' ? <IconWallet size={17} /> : <IconCheck size={17} />}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{svc.title}</div>
          <div className="aai-small aai-muted">
            {svc.supports.map(x => SUPPORT_LABELS[x] || x).join(' · ')}
            {svc.has_secret ? ' · секрет задан' : ''}
          </div>
        </div>
        {/* Флажок «показывать клиентам» — работает без раскрытия формы */}
        <label
          className="aai-row"
          style={{ gap: 7, cursor: 'pointer' }}
          onClick={e => e.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={svc.is_enabled}
            disabled={toggling}
            onChange={async e => {
              const next = e.target.checked
              setToggling(true)
              setErr('')
              try {
                await api.post(`/api/admin/integrations/${svc.service}/toggle`, {
                  is_enabled: next,
                })
                setEnabled(next)
                onSaved(next ? `${svc.title}: показан клиентам` : `${svc.title}: скрыт от клиентов`)
              } catch (err: any) {
                setErr(err.message || 'Не удалось переключить')
              } finally {
                setToggling(false)
              }
            }}
          />
          <span className="aai-small" style={{ whiteSpace: 'nowrap' }}>
            {svc.is_enabled ? 'видно клиентам' : 'скрыто'}
          </span>
        </label>
        {statusBadge}
      </button>
      {err && !open ? (
        <div style={{ padding: '0 18px 12px', color: 'var(--aai-red)', fontSize: 12.5 }}>{err}</div>
      ) : null}

      {open ? (
        <div style={{ padding: '0 18px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {svc.fields.map(f => (
            <label key={f.name} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span className="aai-small" style={{ fontWeight: 600, color: 'var(--aai-text-2)' }}>
                {f.label}{f.type === 'password' && svc.has_secret ? ' (задан)' : ''}
                {f.required ? <span style={{ color: 'var(--aai-red)' }}> *</span> : null}
              </span>
              {f.type === 'textarea' ? (
                <textarea
                  className="aai-textarea"
                  value={values[f.name] || ''}
                  onChange={e => setValues({ ...values, [f.name]: e.target.value })}
                  rows={3}
                  placeholder={f.type === 'textarea' ? f.label : ''}
                />
              ) : f.type === 'bool' ? (
                // да/нет — галочка, а не поле ввода
                <span
                  style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
                  onClick={() =>
                    setValues({
                      ...values,
                      [f.name]: ['1', 'true', 'да'].includes(String(values[f.name]).toLowerCase())
                        ? ''
                        : '1',
                    })
                  }
                >
                  <input
                    type="checkbox"
                    checked={['1', 'true', 'да'].includes(
                      String(values[f.name] || '').toLowerCase(),
                    )}
                    onChange={() => {}}
                    style={{ width: 16, height: 16, cursor: 'pointer' }}
                  />
                  <span className="aai-small">
                    {['1', 'true', 'да'].includes(
                      String(values[f.name] || '').toLowerCase(),
                    )
                      ? 'включено'
                      : 'выключено'}
                  </span>
                </span>
              ) : (
                <input
                  className="aai-input"
                  type={f.type === 'password' ? 'password' : f.type === 'number' ? 'number' : 'text'}
                  value={values[f.name] || ''}
                  onChange={e => setValues({ ...values, [f.name]: e.target.value })}
                  placeholder={
                    f.type === 'password' && svc.has_secret
                      ? 'оставьте пустым, чтобы не менять'
                      : f.label
                  }
                />
              )}
              {f.hint ? <span className="aai-small" style={{ color: 'var(--aai-text-3)' }}>{f.hint}</span> : null}
            </label>
          ))}

          <div className="aai-row" style={{ gap: 16, flexWrap: 'wrap' }}>
            <label className="aai-row" style={{ gap: 7, cursor: 'pointer' }}>
              <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
              <span className="aai-small">Включить сервис</span>
            </label>
            <label className="aai-row" style={{ gap: 7, cursor: 'pointer' }}>
              <input type="checkbox" checked={testMode} onChange={e => setTestMode(e.target.checked)} />
              <span className="aai-small">Тестовый режим</span>
            </label>
            {svc.docs ? (
              <a className="aai-small" href={svc.docs} target="_blank" rel="noreferrer"
                 style={{ color: 'var(--aai-accent)' }}>
                Документация провайдера ↗
              </a>
            ) : null}
          </div>

          {err ? <div style={{ color: 'var(--aai-red)', fontSize: 13 }}>{err}</div> : null}

          <div className="aai-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="aai-btn aai-btn-primary aai-btn-sm" onClick={save} disabled={saving}>
              {saving ? 'Сохраняю…' : saved ? 'Сохранено ✓' : 'Сохранить'}
            </button>
            {svc.has_secret ? (
              <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={clearSecret}>
                Удалить секрет
              </button>
            ) : null}
          </div>

          <div className="aai-small" style={{ color: 'var(--aai-text-3)', display: 'flex', gap: 6, alignItems: 'center' }}>
            <IconLock size={13} /> Секреты хранятся зашифрованными и не отдаются обратно в браузер
          </div>
        </div>
      ) : null}
    </div>
  )
}
