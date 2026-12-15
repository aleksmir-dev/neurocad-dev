// src/components/admin/pages/Articles.tsx — генерация и публикация SEO-статей

import { useEffect, useState } from 'react'
import styles from '../ui/ui.module.css'
import { api, fmtNum, type BlogPost } from '../api.js'
import { IconRefresh, IconEye, IconTrash, IconSpark, IconLink, IconCheck, IconArticle } from '../ui/icons.js'

type Topic = { slug: string; title: string; keywords: string; emoji: string; used: boolean }
type PostsResp = { items: BlogPost[]; stats: { total: number; published: number; drafts: number; views: number } }

export function Articles() {
  const [posts, setPosts] = useState<PostsResp | null>(null)
  const [topics, setTopics] = useState<Topic[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [editing, setEditing] = useState<BlogPost | null>(null)
  const [showTopics, setShowTopics] = useState(false)

  const load = () => {
    api.get<PostsResp>('/api/admin/blog/posts').then(setPosts)
    api.get<Topic[]>('/api/admin/blog/topics').then(setTopics)
  }
  useEffect(load, [])

  const generate = async (t: Topic) => {
    setBusy(t.slug)
    setMsg('')
    try {
      const res = await api.post<{ post: BlogPost; tokens: number }>('/api/admin/blog/generate', {
        title: t.title, keywords: t.keywords, slug: t.slug,
      })
      setMsg(`Готово: «${res.post.title}». Черновик открыт на редактирование.`)
      load()
      setEditing(res.post)
      setShowTopics(false)
    } catch (e: any) {
      setMsg(`Ошибка: ${e.message}`)
    } finally {
      setBusy(null)
    }
  }

  const publish = async (p: BlogPost) => {
    await api.post(`/api/admin/blog/posts/${p.id}/publish`)
    load()
  }
  const remove = async (p: BlogPost) => {
    if (!confirm(`Удалить статью «${p.title}»?`)) return
    await api.del(`/api/admin/blog/posts/${p.id}`)
    load()
  }

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.pageTitle}>Статьи</h1>
          <p className={styles.pageSub}>SEO-контент, который продвигает сайт в Яндексе</p>
        </div>
        <button className="aai-btn aai-btn-primary" onClick={() => setShowTopics(true)}>
          <IconSpark size={16} /> Сгенерировать статью
        </button>
      </div>

      {posts ? (
        <div className={styles.kpiGrid}>
          <Mini label="Всего" value={fmtNum(posts.stats.total)} />
          <Mini label="Опубликовано" value={`${posts.stats.published} / 30`} accent="var(--aai-green)" />
          <Mini label="Черновики" value={fmtNum(posts.stats.drafts)} accent="var(--aai-amber)" />
          <Mini label="Просмотры статей" value={fmtNum(posts.stats.views)} />
        </div>
      ) : null}

      {msg ? <div className="aai-badge aai-badge-accent" style={{ alignSelf: 'flex-start' }}>{msg}</div> : null}

      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Блог</h2>
          <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={load}><IconRefresh size={14} /> Обновить</button>
        </div>
        {posts && posts.items.length === 0 ? (
          <div className="aai-empty">
            Пока нет статей. Нажмите «Сгенерировать статью» — AI напишет черновик по одной из 30 тем.
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>Статья</th><th>Статус</th><th className={styles.numeric}>Просмотры</th><th>Дата</th><th /></tr>
              </thead>
              <tbody>
                {posts?.items.map(p => (
                  <tr key={p.id}>
                    <td>
                      <div className="aai-row" style={{ gap: 10 }}>
                        <span style={{ width: 34, height: 34, borderRadius: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--aai-accent-soft)', color: 'var(--aai-accent)', flexShrink: 0 }}><IconArticle size={18} /></span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 550 }} className="aai-truncate" title={p.title}>{p.title}</div>
                          <div className="aai-small aai-muted">/blog/{p.slug}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      {p.status === 'published'
                        ? <span className="aai-badge aai-badge-pro">Опубликовано</span>
                        : <span className="aai-badge aai-badge-warn">Черновик</span>}
                    </td>
                    <td className={styles.numeric}>{fmtNum(p.views)}</td>
                    <td className="aai-small aai-muted">{p.published_at || p.created_at}</td>
                    <td>
                      <div className="aai-row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                        <button className={styles.chip} style={{ padding: '5px 8px' }} onClick={() => setEditing(p)} title="Редактировать"><IconEye size={14} /></button>
                        {p.status !== 'published' ? (
                          <button className={styles.chip} style={{ padding: '5px 8px' }} onClick={() => publish(p)} title="Опубликовать"><IconCheck size={14} /></button>
                        ) : (
                          <a className={styles.chip} style={{ padding: '5px 8px' }} href={`/blog/${p.slug}`} target="_blank" rel="noreferrer" title="Открыть"><IconLink size={14} /></a>
                        )}
                        <button className={styles.chip} style={{ padding: '5px 8px' }} onClick={() => remove(p)} title="Удалить"><IconTrash size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showTopics ? (
        <TopicsModal topics={topics} busy={busy} onClose={() => setShowTopics(false)} onPick={generate} />
      ) : null}
      {editing ? (
        <Editor post={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />
      ) : null}
    </div>
  )
}

function Mini({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className={styles.kpi}>
      <div className={styles.kpiLabel}>{label}</div>
      <div className={styles.kpiValue} style={{ fontSize: 23, color: accent }}>{value}</div>
    </div>
  )
}

function TopicsModal({ topics, busy, onClose, onPick }: {
  topics: Topic[]; busy: string | null; onClose: () => void; onPick: (t: Topic) => void
}) {
  const free = topics.filter(t => !t.used)
  const used = topics.filter(t => t.used)
  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={`${styles.modal} ${styles.modalWide}`} onClick={e => e.stopPropagation()}>
        <div className={styles.modalHead}>
          <div>
            <div className={styles.panelTitle}>Темы для статей</div>
            <div className="aai-small aai-muted">{free.length} свободных из {topics.length}</div>
          </div>
          <button className="aai-btn aai-btn-ghost aai-btn-sm" onClick={onClose}>✕</button>
        </div>
        <div className={styles.modalBody}>
          <div className="aai-small aai-muted" style={{ marginBottom: 12 }}>
            Выберите тему — DeepSeek напишет статью 900–1400 слов с meta-описанием и ключевыми словами.
            Одна генерация занимает 20–60 секунд.
          </div>
          <div style={{ display: 'grid', gap: 8 }}>
            {free.map(t => (
              <button
                key={t.slug}
                disabled={!!busy}
                onClick={() => onPick(t)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', textAlign: 'left',
                  border: '1px solid var(--aai-border)', borderRadius: 12, background: 'var(--aai-bg-elev)',
                  cursor: busy ? 'wait' : 'pointer', fontFamily: 'inherit', color: 'inherit', width: '100%',
                  opacity: busy && busy !== t.slug ? 0.5 : 1,
                }}
              >
                <span style={{ width: 36, height: 36, borderRadius: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--aai-accent-soft)', color: 'var(--aai-accent)', flexShrink: 0 }}><IconArticle size={19} /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 550, fontSize: 14 }}>{t.title}</div>
                  <div className="aai-small aai-muted">{t.keywords}</div>
                </div>
                {busy === t.slug ? <span className="aai-spinner" style={{ width: 20, height: 20, borderWidth: 2 }} /> : <IconSpark size={18} />}
              </button>
            ))}
          </div>
          {used.length > 0 ? (
            <>
              <div className="aai-small aai-muted" style={{ margin: '18px 0 8px' }}>Уже написаны</div>
              <div style={{ display: 'grid', gap: 6 }}>
                {used.map(t => (
                  <div key={t.slug} className="aai-small aai-muted" style={{ display: 'flex', gap: 8 }}>
                    <IconCheck size={14} /> {t.title}
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function Editor({ post, onClose, onSaved }: { post: BlogPost; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(post.title)
  const [desc, setDesc] = useState(post.description)
  const [keywords, setKeywords] = useState(post.keywords)
  const [body, setBody] = useState(post.body_md || '')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!post.body_md) {
      api.get<BlogPost>(`/api/admin/blog/posts/${post.id}`).then(p => setBody(p.body_md || ''))
    }
  }, [post.id])

  const save = async (publishNow: boolean) => {
    setSaving(true)
    try {
      await api.patch(`/api/admin/blog/posts/${post.id}`, {
        title, description: desc, keywords, body_md: body,
        ...(publishNow ? { status: 'published' } : {}),
      })
      onSaved()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={`${styles.modal} ${styles.modalWide}`} onClick={e => e.stopPropagation()}>
        <div className={styles.modalHead}>
          <div className={styles.panelTitle}>{post.id ? 'Редактор статьи' : 'Новая статья'}</div>
          <span className={`aai-badge ${post.status === 'published' ? 'aai-badge-pro' : 'aai-badge-warn'}`}>
            {post.status === 'published' ? 'Опубликовано' : 'Черновик'}
          </span>
        </div>
        <div className={styles.modalBody}>
          <div className={styles.field}>
            <label className={styles.label}>Заголовок</label>
            <input className="aai-input" value={title} onChange={e => setTitle(e.target.value)} />
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Meta-описание (150–160 знаков)</label>
            <textarea className="aai-textarea" value={desc} onChange={e => setDesc(e.target.value)} rows={2} />
            <span className="aai-small aai-muted">{desc.length} знаков</span>
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Ключевые слова</label>
            <input className="aai-input" value={keywords} onChange={e => setKeywords(e.target.value)} />
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Текст (Markdown)</label>
            <textarea
              className="aai-textarea"
              value={body}
              onChange={e => setBody(e.target.value)}
              rows={16}
              style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13 }}
              placeholder="## Подзаголовок&#10;&#10;Текст статьи…"
            />
          </div>
        </div>
        <div className={styles.modalFoot}>
          <button className="aai-btn aai-btn-ghost" onClick={onClose}>Отмена</button>
          <button className="aai-btn aai-btn-ghost" onClick={() => save(false)} disabled={saving}>Сохранить</button>
          <button className="aai-btn aai-btn-primary" onClick={() => save(true)} disabled={saving}>
            {post.status === 'published' ? 'Сохранить' : 'Опубликовать'}
          </button>
        </div>
      </div>
    </div>
  )
}
