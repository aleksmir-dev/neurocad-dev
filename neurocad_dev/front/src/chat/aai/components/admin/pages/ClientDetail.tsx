// src/components/admin/pages/ClientDetail.tsx — карточка клиента в модалке

import { useEffect, useState } from 'react'
import styles from '../ui/ui.module.css'
import { api, type Client } from '../api.js'
import { IconX, IconCheck, IconTrash, IconSearch } from '../ui/icons.js'

type Props = { clientId: number; onClose: () => void; onChanged: () => void }

type Detail = {
  client: Client
  chats: { id: string; title: string; created_at: number; updated_at: number }[]
  events: { kind: string; detail: string; ts: string }[]
  promos: { code: string; days: number; created_at: string }[]
  visits: number
  signup_utm: string
}

const KIND_LABELS: Record<string, string> = {
  register: 'Регистрация',
  login: 'Вход',
  pro_on: 'Продление Pro',
  pro_off: 'Отключение Pro',
  promo: 'Промокод',
  block: 'Блокировка',
  unblock: 'Разблокировка',
  verify: 'Подтверждение email',
  note: 'Заметка',
}
const KIND_COLORS: Record<string, string> = {
  register: 'var(--aai-green)',
  login: 'var(--aai-accent)',
  pro_on: 'var(--aai-green)',
  pro_off: 'var(--aai-amber)',
  block: 'var(--aai-red)',
  unblock: 'var(--aai-green)',
  verify: 'var(--aai-purple)',
}

export function ClientDetail({ clientId, onClose, onChanged }: Props) {
  const [detail, setDetail] = useState<Detail | null>(null)
  const [note, setNote] = useState('')
  const [days, setDays] = useState('30')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')

  const load = () => {
    api.get<Detail>(`/api/admin/crm/clients/${clientId}`).then(d => {
      setDetail(d)
      setNote(d.client.note || '')
    })
  }
  useEffect(load, [clientId])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label)
    setMsg('')
    try {
      await fn()
      load()
      onChanged()
    } catch (e: any) {
      setMsg(e.message || 'Ошибка')
    } finally {
      setBusy('')
    }
  }

  if (!detail) {
    return (
      <div className={styles.modalBackdrop} onClick={onClose}>
        <div className={styles.modal} onClick={e => e.stopPropagation()}>
          <div style={{ padding: 40 }}><div className="aai-skeleton" style={{ height: 200 }} /></div>
        </div>
      </div>
    )
  }

  const c = detail.client

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={`${styles.modal} ${styles.modalWide}`} onClick={e => e.stopPropagation()}>
        <div className={styles.modalHead}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ width: 40, height: 40, borderRadius: 12, background: 'var(--aai-accent-soft)', color: 'var(--aai-accent)', display: 'grid', placeItems: 'center', fontWeight: 700 }}>
              {c.email.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <div className={styles.panelTitle}>{c.email}</div>
              <div className="aai-small aai-muted">
                ID {c.id} · {c.is_verified ? 'email подтверждён' : 'email не подтверждён'}
                {c.is_superuser ? ' · администратор' : ''}
              </div>
            </div>
          </div>
          <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={onClose}><IconX size={16} /></button>
        </div>

        <div className={styles.modalBody}>
          <div className={styles.grid2r}>
            <div>
              <div className="aai-row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                {c.plan === 'pro'
                  ? <span className="aai-badge aai-badge-pro">Pro до {c.pro_until}</span>
                  : <span className="aai-badge aai-badge-free">Free</span>}
                {!c.is_active ? <span className="aai-badge aai-badge-danger">Заблокирован</span> : null}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 13 }}>
                <InfoRow label="Регистрация" value={c.created_at || '—'} />
                <InfoRow label="Последний вход" value={c.last_login_at || '—'} />
                <InfoRow label="Чатов" value={String(c.chats)} />
                <InfoRow label="Сообщений сегодня" value={String(c.messages_today)} />
                <InfoRow label="Источник" value={c.source_display} />
                <InfoRow label="Просмотров сайта" value={String(detail.visits)} />
              </div>

              <div className={styles.divider} style={{ margin: '16px 0' }} />

              <div className={styles.label}>Управление подпиской</div>
              <div className="aai-row" style={{ margin: '8px 0 6px', flexWrap: 'wrap' }}>
                <select className="aai-select" value={days} onChange={e => setDays(e.target.value)} style={{ width: 'auto' }}>
                  <option value="7">+7 дней</option>
                  <option value="30">+30 дней</option>
                  <option value="90">+90 дней</option>
                  <option value="365">+365 дней</option>
                </select>
                <button
                  className="aai-btn aai-btn-primary aai-btn-sm"
                  disabled={!!busy}
                  onClick={() => act('pro', () => api.post(`/api/admin/crm/clients/${c.id}/pro`, { days: Number(days) }))}
                >
                  {busy === 'pro' ? '…' : 'Продлить Pro'}
                </button>
                {c.plan === 'pro' ? (
                  <button
                    className="aai-btn aai-btn-ghost aai-btn-sm"
                    disabled={!!busy}
                    onClick={() => act('off', () => api.post(`/api/admin/crm/clients/${c.id}/pro`, { days: 0 }))}
                  >
                    Отключить
                  </button>
                ) : null}
              </div>

              <div className="aai-row" style={{ flexWrap: 'wrap', gap: 8 }}>
                {!c.is_verified ? (
                  <button
                    className="aai-btn aai-btn-soft aai-btn-sm"
                    disabled={!!busy}
                    onClick={() => act('verify', () => api.post(`/api/admin/crm/clients/${c.id}/verify`))}
                  >
                    <IconCheck size={14} /> Подтвердить email
                  </button>
                ) : null}
                {!c.is_superuser ? (
                  <button
                    className="aai-btn aai-btn-soft aai-btn-sm"
                    disabled={!!busy}
                    onClick={() => {
                      api.post(`/api/admin/impersonate/${c.id}`)
                        .then(() => { window.location.href = '/' })
                        .catch(() => alert('Не удалось войти под пользователем'))
                    }}
                  >
                    👁 Войти как клиент
                  </button>
                ) : null}
                {!c.is_superuser ? (
                  <button
                    className={`aai-btn ${c.is_active ? 'aai-btn-danger' : 'aai-btn-soft'} aai-btn-sm`}
                    disabled={!!busy}
                    onClick={() => act('block', () => api.post(`/api/admin/crm/clients/${c.id}/block`, { block: c.is_active }))}
                  >
                    {c.is_active ? 'Заблокировать' : 'Разблокировать'}
                  </button>
                ) : null}
                {!c.is_superuser ? (
                  <button
                    className="aai-btn aai-btn-ghost aai-btn-sm"
                    disabled={!!busy}
                    onClick={() => {
                      if (confirm(`Скрыть аккаунт ${c.email}? Данные сохранятся, аккаунт можно восстановить.`)) {
                        act('delete', () => api.del(`/api/admin/crm/clients/${c.id}`)).then(onClose)
                      }
                    }}
                  >
                    <IconTrash size={14} /> Удалить
                  </button>
                ) : null}
              </div>

              <div className={styles.field} style={{ marginTop: 16 }}>
                <label className={styles.label}>Заметка о клиенте</label>
                <textarea
                  className="aai-textarea"
                  placeholder="Что важно помнить об этом клиенте…"
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  rows={3}
                />
                <div className="aai-row" style={{ justifyContent: 'space-between' }}>
                  <span className="aai-small aai-muted">Видно только администратору</span>
                  <button
                    className="aai-btn aai-btn-soft aai-btn-sm"
                    disabled={!!busy}
                    onClick={() => act('note', () => api.post(`/api/admin/crm/clients/${c.id}/note`, { note }))}
                  >
                    Сохранить
                  </button>
                </div>
              </div>
              {msg ? <div style={{ color: 'var(--aai-red)', fontSize: 13, marginTop: 6 }}>{msg}</div> : null}
            </div>

            <div>
              <div className={styles.label} style={{ marginBottom: 10 }}>История</div>
              {detail.events.length === 0 ? (
                <div className="aai-empty" style={{ padding: 20 }}>Событий пока нет</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 340, overflowY: 'auto', paddingRight: 4 }}>
                  {detail.events.map((e, i) => (
                    <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                      <span className={styles.dot} style={{ background: KIND_COLORS[e.kind] || 'var(--aai-text-3)', marginTop: 5 }} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 550 }}>{KIND_LABELS[e.kind] || e.kind}</div>
                        {e.detail ? <div className="aai-small aai-muted">{e.detail}</div> : null}
                        <div className="aai-small" style={{ color: 'var(--aai-text-3)', fontSize: 11.5 }}>{e.ts}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className={styles.label} style={{ marginTop: 16, marginBottom: 8 }}>Чаты ({detail.chats.length})</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflowY: 'auto' }}>
                {detail.chats.length === 0 ? <div className="aai-small aai-muted">Нет чатов</div> :
                  detail.chats.slice(0, 10).map(ch => (
                    <div key={ch.id} className="aai-small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <IconSearch size={13} className="aai-muted" />
                      <span className="aai-truncate" style={{ maxWidth: 220 }}>{ch.title || 'Без названия'}</span>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>

        <div className={styles.modalFoot}>
          <button className="aai-btn aai-btn-ghost" onClick={onClose}>Закрыть</button>
        </div>
      </div>
    </div>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="aai-small aai-muted">{label}</div>
      <div style={{ fontWeight: 550 }}>{value}</div>
    </div>
  )
}
