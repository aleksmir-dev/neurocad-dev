// src/components/admin/pages/MailClient.tsx — почтовый клиент администратора
//
// Три колонки: папки | список писем | просмотр и ответ.
// Настройки SMTP/IMAP — в отдельном окне (кнопка «Настройки»).

import { useCallback, useEffect, useState } from 'react'
import styles from '../ui/ui.module.css'
import { api } from '../api.js'
import { IconRefresh, IconMail, IconSettings } from '../ui/icons.js'

type Folder = { name: string; title?: string; special?: boolean; flags: string }
type Letter = {
  imap_id: string
  from: string
  to: string
  subject: string
  date: string
  unseen: boolean
}
type Attachment = { index: number; name: string; size: number; type: string }
type FullLetter = {
  imap_id: string
  from: string
  to: string
  subject: string
  date: string
  body: string
  html?: string | null
  folder?: string
  attachments?: Attachment[]
}

const FOLDER_LABEL: Record<string, string> = {
  INBOX: 'Входящие',
  'INBOX.Sent': 'Отправленные',
  'INBOX.Trash': 'Удалённые',
  'INBOX.Junk': 'Спам',
  'INBOX.Drafts': 'Черновики',
}

const label = (name: string) => FOLDER_LABEL[name] || name.replace('INBOX.', '')

export function MailClient() {
  const [folders, setFolders] = useState<Folder[]>([])
  const [folder, setFolder] = useState('INBOX')
  const [letters, setLetters] = useState<Letter[]>([])
  const [letter, setLetter] = useState<FullLetter | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [query, setQuery] = useState('')
  const [unseenOnly, setUnseenOnly] = useState(false)
  const PER_PAGE = 30

  const pages = Math.max(1, Math.ceil(total / PER_PAGE))

  // В «Отправленных» важнее получить адресата, а не автора письма
  const isOutgoing = (f: string) => f.toUpperCase().includes('SENT')
  const personOf = (l: Letter) =>
    isOutgoing(folder) ? (l.to || '(без получателя)') : l.from

  // окно настроек SMTP/IMAP
  const [cfgOpen, setCfgOpen] = useState(false)
  const [cfg, setCfg] = useState<any>({ imap_port: 993, sent_folder: 'Sent' })
  const [cfgMsg, setCfgMsg] = useState('')
  // настройки SMTP — отправка писем
  const [smtp, setSmtp] = useState<any>({ smtp_port: 465 })
  const [smtpMsg, setSmtpMsg] = useState('')

  const loadFolders = useCallback(async () => {
    try {
      const d = await api.get<{ folders: Folder[] }>('/api/admin/mail/folders')
      setFolders(d.folders || [])
    } catch (e: any) {
      setErr(e.message || 'IMAP не настроен')
    }
  }, [])

  const loadLetters = useCallback(async (
    f: string, pg = 1, q = '', un = false,
  ) => {
    setLoading(true)
    setErr('')
    try {
      const d = await api.get<{ letters: Letter[]; total: number; page: number }>(
        `/api/admin/mail/list?folder=${encodeURIComponent(f)}`
        + `&limit=${PER_PAGE}&page=${pg}`
        + `&q=${encodeURIComponent(q)}&unseen=${un}`,
      )
      setLetters(d.letters || [])
      setTotal(d.total || 0)
      setPage(d.page || pg)
    } catch (e: any) {
      setErr(e.message || 'Не удалось загрузить письма')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadFolders()
    loadLetters('INBOX')
  }, [])

  const openLetter = async (l: Letter) => {
    try {
      const d = await api.get<FullLetter>(
        `/api/admin/mail/read?folder=${encodeURIComponent(folder)}&imap_id=${encodeURIComponent(l.imap_id)}`,
      )
      setLetter(d)
      // отметим прочитанным в списке
      setLetters(prev => prev.map(x => (x.imap_id === l.imap_id ? { ...x, unseen: false } : x)))
    } catch (e: any) {
      setErr(e.message || 'Не удалось открыть письмо')
    }
  }

  const switchFolder = (f: string) => {
    setFolder(f)
    setLetter(null)
    setQuery('')
    setPage(1)
    loadLetters(f, 1, '', unseenOnly)
  }

  const goPage = (pg: number) => {
    if (pg < 1 || pg > pages) return
    setLetter(null)
    loadLetters(folder, pg, query, unseenOnly)
  }

  const runSearch = () => {
    setLetter(null)
    setPage(1)
    loadLetters(folder, 1, query, unseenOnly)
  }

  const openCfg = async () => {
    setCfgMsg('')
    try {
      const d = await api.get('/api/admin/mail/settings')
      setCfg(d)
    } catch {
      /* первичная настройка */
    }
    try {
      const s = await api.get('/api/settings/smtp')
      setSmtp(s)
    } catch {
      /* ещё не задано */
    }
    setCfgOpen(true)
  }

  const saveCfg = async () => {
    setCfgMsg('')
    try {
      const d = await api.post<any>('/api/admin/mail/settings', cfg)
      setCfgMsg(d.message || 'Сохранено')
      loadFolders()
    } catch (e: any) {
      setCfgMsg(e.message || 'Ошибка')
    }
  }

  const saveSmtp = async () => {
    setSmtpMsg('')
    try {
      const d = await api.post<any>('/api/settings/smtp', smtp)
      setSmtpMsg(d.message || 'Сохранено')
    } catch (e: any) {
      setSmtpMsg(e.message || 'Ошибка')
    }
  }

  const testSmtp = async () => {
    setSmtpMsg('Отправляю тестовое письмо…')
    try {
      const d = await api.post<any>('/api/settings/smtp/test', smtp)
      setSmtpMsg(d.ok ? (d.message || 'Письмо отправлено') : (d.error || 'Не удалось'))
    } catch (e: any) {
      setSmtpMsg(e.message || 'Ошибка')
    }
  }

  const testCfg = async () => {
    setCfgMsg('Проверяю…')
    try {
      const d = await api.post<any>('/api/admin/mail/test', {})
      setCfgMsg(d.ok ? `Соединение работает. Папок: ${(d.folders || []).length}` : (d.error || 'Ошибка'))
    } catch (e: any) {
      setCfgMsg(e.message || 'Ошибка')
    }
  }

  return (
    <div className={styles.page} style={{ height: '100%', minHeight: 0 }}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.pageTitle}>Почта</h1>
          <p className={styles.pageSub}>Чтение и ответы на письма · assistant-ai.ru</p>
        </div>
        <div className="aai-row" style={{ gap: 8 }}>
          <button className="aai-btn aai-btn-ghost" onClick={openCfg}>
            <IconSettings size={16} /> Настройки
          </button>
          <button className="aai-btn aai-btn-ghost" onClick={() => loadLetters(folder)}>
            <IconRefresh size={16} /> Обновить
          </button>
        </div>
      </div>

      {err ? <div className="aai-badge aai-badge-danger" style={{ alignSelf: 'flex-start' }}>{err}</div> : null}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '200px minmax(0,1fr) minmax(0,1.3fr)',
          gap: 14,
          flex: 1,
          minHeight: 0,
        }}
      >
        {/* Папки */}
        <div className={styles.panel} style={{ padding: 8, overflowY: 'auto' }}>
          <div className="aai-small aai-muted" style={{ padding: '6px 10px' }}>Папки</div>
          {folders.map(f => (
            <button
              key={f.name}
              onClick={() => switchFolder(f.name)}
              style={{
                display: 'block', width: '100%', textAlign: 'left',
                padding: '9px 12px', borderRadius: 9, border: 'none',
                background: folder === f.name ? 'var(--aai-accent-soft)' : 'none',
                color: folder === f.name ? 'var(--aai-accent)' : 'var(--aai-text-2)',
                fontWeight: folder === f.name ? 600 : 500,
                fontSize: 13.5, cursor: 'pointer', fontFamily: 'inherit',
              }}
            >
              {f.title || label(f.name)}
            </button>
          ))}
        </div>

        {/* Список писем */}
        <div className={styles.panel} style={{ padding: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--aai-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontWeight: 600, fontSize: 14, flex: 1 }}>
                {folders.find(f => f.name === folder)?.title || label(folder)}
                {total > 0 && (
                  <span className="aai-small aai-muted" style={{ fontWeight: 400, marginLeft: 8 }}>
                    {total}
                  </span>
                )}
              </span>
              <label
                className="aai-small"
                style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer', color: 'var(--aai-text-2)' }}
                title="Только непрочитанные"
              >
                <input
                  type="checkbox"
                  checked={unseenOnly}
                  onChange={e => {
                    setUnseenOnly(e.target.checked)
                    setPage(1)
                    setLetter(null)
                    loadLetters(folder, 1, query, e.target.checked)
                  }}
                />
                Новые
              </label>
            </div>
            <form
              onSubmit={e => { e.preventDefault(); runSearch() }}
              style={{ display: 'flex', gap: 6, marginTop: 8 }}
            >
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Поиск: тема, адрес, текст"
                style={{
                  flex: 1, padding: '7px 10px', borderRadius: 8,
                  border: '1px solid var(--aai-border)', fontSize: 13,
                  background: 'var(--aai-bg)', color: 'var(--aai-text)',
                  fontFamily: 'inherit', outline: 'none',
                }}
              />
              <button type="submit" className="aai-btn aai-btn-ghost" style={{ padding: '6px 12px' }}>
                Найти
              </button>
            </form>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
            {loading ? (
              <div className="aai-empty">Загрузка…</div>
            ) : letters.length === 0 ? (
              <div className="aai-empty">Писем нет</div>
            ) : (
              letters.map(l => (
                <button
                  key={l.imap_id}
                  onClick={() => openLetter(l)}
                  style={{
                    display: 'block', width: '100%', textAlign: 'left',
                    padding: '11px 16px', border: 'none',
                    borderBottom: '1px solid var(--aai-border)',
                    background: letter?.imap_id === l.imap_id ? 'var(--aai-accent-soft)' : 'none',
                    cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >
                  <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
                    {l.unseen ? (
                      <span style={{ color: 'var(--aai-accent)', fontSize: 10 }}>●</span>
                    ) : null}
                    <span style={{ fontSize: 12.5, fontWeight: l.unseen ? 700 : 500, color: 'var(--aai-text)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {isOutgoing(folder) ? 'Кому: ' : ''}{personOf(l)}
                    </span>
                  </div>
                  <div className="aai-small" style={{ color: 'var(--aai-text-2)', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {l.subject}
                  </div>
                  <div className="aai-small" style={{ color: 'var(--aai-text-3)', marginTop: 2, fontSize: 11 }}>
                    {l.date?.slice(0, 31)}
                  </div>
                </button>
              ))
            )}
          </div>
          {pages > 1 && (
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '8px 12px', borderTop: '1px solid var(--aai-border)',
              fontSize: 12.5, color: 'var(--aai-text-2)',
            }}>
              <button
                className="aai-btn aai-btn-ghost"
                style={{ padding: '4px 10px' }}
                disabled={page <= 1}
                onClick={() => goPage(page - 1)}
              >
                ←
              </button>
              <span>{page} из {pages}</span>
              <button
                className="aai-btn aai-btn-ghost"
                style={{ padding: '4px 10px' }}
                disabled={page >= pages}
                onClick={() => goPage(page + 1)}
              >
                →
              </button>
            </div>
          )}
        </div>

        {/* Просмотр письма */}
        <div className={styles.panel} style={{ padding: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {letter ? (
            <EmailView
              letter={letter}
              onSent={() => setLetter(null)}
            />
          ) : (
            <div className="aai-empty" style={{ margin: 'auto', maxWidth: 260, textAlign: 'center' }}>
              <IconMail size={28} />
              <div style={{ marginTop: 10 }}>Выберите письмо слева</div>
            </div>
          )}
        </div>
      </div>

      {/* Окно настроек SMTP/IMAP */}
      {cfgOpen ? (
        <div
          onClick={() => setCfgOpen(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{ background: '#fff', borderRadius: 14, width: 'min(480px,100%)', padding: 22, maxHeight: '90vh', overflowY: 'auto' }}
          >
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 14 }}>Настройки почты</div>

            {/* ---- SMTP: отправка ---- */}
            <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 8, color: 'var(--aai-text)' }}>
              SMTP — отправка писем
            </div>

            {[
              ['smtp_host', 'Сервер', 'smtp.beget.com'],
              ['smtp_port', 'Порт', '465'],
              ['smtp_user', 'Логин', 'admin@assistent-ai.ru'],
              ['smtp_pass', 'Пароль', 'пусто — не менять'],
              ['smtp_from', 'Адрес отправителя', 'admin@assistent-ai.ru'],
            ].map(([key, title, hint]) => (
              <label key={key} style={{ display: 'block', marginBottom: 10 }}>
                <div className="aai-small" style={{ fontWeight: 600, marginBottom: 4, color: 'var(--aai-text-2)' }}>{title}</div>
                <input
                  className="aai-input"
                  type={key === 'smtp_pass' ? 'password' : 'text'}
                  placeholder={hint}
                  value={smtp[key] ?? ''}
                  onChange={e => setSmtp({ ...smtp, [key]: key === 'smtp_port' ? Number(e.target.value) || 465 : e.target.value })}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </label>
            ))}

            {smtpMsg ? <div className="aai-small" style={{ color: 'var(--aai-accent)', marginBottom: 10 }}>{smtpMsg}</div> : null}

            <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
              <button className="aai-btn aai-btn-primary aai-btn-sm" onClick={saveSmtp}>Сохранить SMTP</button>
              <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={testSmtp}>Проверить SMTP</button>
            </div>

            <div style={{ height: 1, background: 'var(--aai-border)', margin: '0 0 18px' }} />

            {/* ---- IMAP: чтение ---- */}
            <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 8, color: 'var(--aai-text)' }}>
              IMAP — чтение писем
            </div>


            {[
              ['imap_host', 'IMAP-сервер', 'imap.beget.com'],
              ['imap_port', 'Порт', '993'],
              ['imap_user', 'Логин', 'admin@assistent-ai.ru'],
              ['password', 'Пароль', 'пусто — взять от SMTP'],
              ['sent_folder', 'Папка «Отправленные»', 'INBOX.Sent'],
            ].map(([key, title, hint]) => (
              <label key={key} style={{ display: 'block', marginBottom: 10 }}>
                <div className="aai-small" style={{ fontWeight: 600, marginBottom: 4, color: 'var(--aai-text-2)' }}>{title}</div>
                <input
                  className="aai-input"
                  type={key === 'password' ? 'password' : 'text'}
                  placeholder={hint}
                  value={cfg[key] ?? ''}
                  onChange={e => setCfg({ ...cfg, [key]: key === 'imap_port' ? Number(e.target.value) || 993 : e.target.value })}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </label>
            ))}

            {cfgMsg ? <div className="aai-small" style={{ color: 'var(--aai-accent)', marginBottom: 10 }}>{cfgMsg}</div> : null}

            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <button className="aai-btn aai-btn-primary aai-btn-sm" onClick={saveCfg}>Сохранить</button>
              <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={testCfg}>Проверить</button>
              <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={() => setCfgOpen(false)}>Закрыть</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function EmailView({ letter, onSent }: { letter: FullLetter; onSent: () => void }) {
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [showReply, setShowReply] = useState(false)

  const send = async () => {
    if (!reply.trim()) return
    setBusy(true)
    setMsg('')
    try {
      const d = await api.post<any>('/api/admin/mail/reply', {
        to: letter.from,
        subject: letter.subject.startsWith('Re:') ? letter.subject : `Re: ${letter.subject}`,
        text: reply,
      })
      setMsg(d.message || 'Отправлено')
      setReply('')
      setShowReply(false)
      onSent()
    } catch (e: any) {
      setMsg(e.message || 'Не удалось отправить')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--aai-border)' }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>{letter.subject || '(без темы)'}</div>
        <div className="aai-small aai-muted">
          От: {letter.from}<br />
          Кому: {letter.to}<br />
          {letter.date}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '16px 18px', minHeight: 0 }}>
        {letter.html ? (
          <iframe
            title="письмо"
            sandbox=""
            srcDoc={letter.html}
            style={{
              width: '100%', minHeight: 420, border: 'none',
              background: 'transparent',
            }}
          />
        ) : (
          <div style={{ fontSize: 14, lineHeight: 1.65, whiteSpace: 'pre-wrap' }}>
            {letter.body || '(пустое письмо)'}
          </div>
        )}

        {/* Вложения: имя, размер, тип */}
        {letter.attachments && letter.attachments.length > 0 ? (
          <div style={{ marginTop: 18, borderTop: '1px solid var(--aai-border)', paddingTop: 12 }}>
            <div className="aai-small" style={{ fontWeight: 600, color: 'var(--aai-text-2)', marginBottom: 8 }}>
              Вложения ({letter.attachments.length})
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {letter.attachments.map(a => (
                <a
                  key={a.index}
                  href={`/api/admin/mail/attachment?folder=${encodeURIComponent(letter.folder || 'INBOX')}&imap_id=${encodeURIComponent(letter.imap_id)}&index=${a.index}`}
                  download={a.name}
                  title={`Скачать ${a.name}`}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    padding: '8px 12px', border: '1px solid var(--aai-border)',
                    borderRadius: 8, background: 'var(--aai-bg-2, #f7f8fa)',
                    fontSize: 12.5, maxWidth: '100%', textDecoration: 'none',
                    color: 'inherit', cursor: 'pointer',
                  }}
                >
                  <span style={{ fontSize: 16 }}>📎</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 260, textDecoration: 'underline' }}>
                    {a.name}
                  </span>
                  <span className="aai-muted" style={{ whiteSpace: 'nowrap' }}>
                    {a.size > 1024 ? `${Math.round(a.size / 1024)} КБ` : `${a.size} Б`}
                  </span>
                  <span style={{ fontSize: 14 }}>⤓</span>
                </a>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {msg ? <div className="aai-small" style={{ padding: '8px 18px', color: 'var(--aai-accent)' }}>{msg}</div> : null}

      <div style={{ borderTop: '1px solid var(--aai-border)', padding: 14 }}>
        {showReply ? (
          <>
            <textarea
              className="aai-input"
              rows={4}
              placeholder="Текст ответа…"
              value={reply}
              onChange={e => setReply(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', marginBottom: 8 }}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="aai-btn aai-btn-primary aai-btn-sm" onClick={send} disabled={busy}>
                {busy ? 'Отправляю…' : 'Отправить'}
              </button>
              <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={() => setShowReply(false)}>
                Отмена
              </button>
            </div>
          </>
        ) : (
          <button className="aai-btn aai-btn-primary aai-btn-sm" onClick={() => setShowReply(true)}>
            Ответить
          </button>
        )}
      </div>
    </>
  )
}
