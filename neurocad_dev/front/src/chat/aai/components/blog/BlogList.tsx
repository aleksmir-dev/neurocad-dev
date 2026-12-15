// src/components/blog/BlogList.tsx — список статей

import { useEffect, useState } from 'react'
import './Blog.css'
import { api } from '../admin/api.js'
import { useSeo } from './useSeo.js'

export type PostItem = {
  id: number
  slug: string
  title: string
  description: string
  cover_emoji: string
  published_at: string | null
  views: number
  keywords: string
  svg: string
  svg_card: string
  og_image?: string
}

type Props = { onNavigate: (path: string) => void; isAuthenticated: boolean }

/** Сколько статей на одной странице каталога */
const PER_PAGE = 9

export function BlogList({ onNavigate, isAuthenticated }: Props) {
  const [posts, setPosts] = useState<PostItem[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)

  useSeo({
    title: 'Блог о DeepSeek и AI — Ассистент',
    description: 'Статьи о лимитах DeepSeek, тарифах и практике работы с нейросетями в России.',
    path: '/blog',
    image: '/api/blog/og/home.svg',
  })

  useEffect(() => {
    api.get<PostItem[]>('/api/blog/posts').then(p => setPosts(p)).finally(() => setLoading(false))
  }, [])

  const filtered = q
    ? posts.filter(p => (p.title + p.description + p.keywords).toLowerCase().includes(q.toLowerCase()))
    : posts

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE))
  const current = Math.min(page, totalPages)
  const visible = filtered.slice((current - 1) * PER_PAGE, current * PER_PAGE)

  // поиск сбрасывает на первую страницу
  useEffect(() => {
    setPage(1)
  }, [q])

  return (
    <div className="blog-page">
      <header className="blog-header">
        <div className="blog-container blog-header-inner">
          <button className="blog-logo" onClick={() => onNavigate('/')}>
            <span className="blog-logo-mark">A</span><span><b>Ассистент</b></span>
          </button>
          <nav className="blog-nav">
            <button onClick={() => onNavigate('/')}>Главная</button>
            <button onClick={() => onNavigate('/blog')} className="active">Блог</button>
            {/* Поддержка: открывает чат с агентом поддержки */}

            <button className="blog-btn blog-btn-primary" onClick={() => onNavigate(isAuthenticated ? '/' : '/login')}>
              {isAuthenticated ? 'К чату' : 'Начать бесплатно'}
            </button>
          </nav>
        </div>
      </header>

      <main className="blog-container" style={{ padding: '48px 24px 72px' }}>
        <div className="blog-hero">
          <h1>Блог Ассистент</h1>
          <p>Разбираем лимиты, тарифы и практику использования нейросетей в России.</p>
          <input
            className="blog-search"
            placeholder="Поиск по статьям…"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>

        {loading ? (
          <div className="blog-grid">
            {[0, 1, 2].map(i => <div key={i} className="aai-skeleton" style={{ height: 180 }} />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="blog-empty">
            {posts.length === 0 ? 'Статьи скоро появятся — заходите позже.' : 'Ничего не найдено.'}
          </div>
        ) : (
          <>
          <div className="blog-grid">
            {visible.map(p => (
              <button key={p.id} className="blog-card" onClick={() => onNavigate(`/blog/${p.slug}`)}>
                <span className="blog-card-art">
                  <img src={p.svg_card} alt="" loading="lazy" width={720} height={400} />
                </span>
                <h2>{p.title}</h2>
                <p>{p.description}</p>
                <div className="blog-card-foot">
                  <span>{p.published_at || 'скоро'}</span>
                  <span>· {p.views} просмотров</span>
                </div>
              </button>
            ))}
          </div>

          {totalPages > 1 && (
            <nav className="blog-pager" aria-label="Страницы статей">
              <button
                className="blog-pager-btn"
                onClick={() => setPage(current - 1)}
                disabled={current === 1}
              >
                ← Назад
              </button>

              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter(n => n === 1 || n === totalPages || Math.abs(n - current) <= 1)
                .map((n, idx, arr) => (
                  <span key={n} style={{ display: 'contents' }}>
                    {idx > 0 && arr[idx - 1] !== n - 1 && (
                      <span className="blog-pager-gap">…</span>
                    )}
                    <button
                      className={`blog-pager-num${n === current ? ' active' : ''}`}
                      onClick={() => setPage(n)}
                      aria-current={n === current ? 'page' : undefined}
                    >
                      {n}
                    </button>
                  </span>
                ))}

              <button
                className="blog-pager-btn"
                onClick={() => setPage(current + 1)}
                disabled={current === totalPages}
              >
                Вперёд →
              </button>
            </nav>
          )}

          {totalPages > 1 && (
            <p className="blog-pager-info">
              Страница {current} из {totalPages} · всего статей: {filtered.length}
            </p>
          )}
          </>
        )}
      </main>

      <footer className="blog-footer">
        <div className="blog-container">
          © 2026 Ассистент · <button className="blog-link" onClick={() => onNavigate('/policy')}>Политика</button> ·{' '}
          <button className="blog-link" onClick={() => onNavigate('/rules')}>Правила</button>
          <p
            className="blog-support"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px 14px',
              fontSize: '13px',
              marginTop: '10px',
            }}
          >
            <span style={{ opacity: 0.7 }}>Поддержка:</span>
            <a
              href="https://max.ru/join/iM3e-0BfoBRfHKf1az-yWh4ghqS4zDE6qLGH1StIjRA"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'inherit', textDecoration: 'underline' }}
            >
              группа в MAX
            </a>
            <a
              className="blog-link"
              href="mailto:support@aleksmir.ru"
              style={{ color: 'inherit', textDecoration: 'underline' }}
            >
              поддержка
            </a>
          </p>
        </div>
      </footer>
    </div>
  )
}
