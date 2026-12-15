// src/components/blog/BlogPostView.tsx — страница статьи

import { useEffect, useState } from 'react'
import './Blog.css'
import { api } from '../admin/api.js'
import { MarkdownBody, estimateReadMinutes } from './md.js'
import type { PostItem } from './BlogList.js'
import { IconArticle } from '../admin/ui/icons.js'
import { useSeo } from './useSeo.js'

type Props = { slug: string; onNavigate: (path: string) => void; isAuthenticated: boolean }

type FullPost = PostItem & { body_md: string; source: string; og_image?: string }

export function BlogPostView({ slug, onNavigate, isAuthenticated }: Props) {
  const [post, setPost] = useState<FullPost | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [others, setOthers] = useState<PostItem[]>([])

  useSeo({
    title: post ? `${post.title} — Ассистент` : 'Статья — Ассистент',
    description: post?.description,
    path: `/blog/${slug}`,
    image: post ? post.og_image : undefined,
  })

  useEffect(() => {
    setPost(null)
    setNotFound(false)
    api.get<FullPost>(`/api/blog/posts/${slug}`)
      .then(p => {
        setPost(p)
        // JSON-LD Article
        const ld = document.createElement('script')
        ld.type = 'application/ld+json'
        ld.id = 'blog-jsonld'
        document.getElementById('blog-jsonld')?.remove()
        ld.textContent = JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: p.title,
          description: p.description,
          datePublished: p.published_at,
          author: { '@type': 'Organization', name: 'Ассистент' },
          publisher: { '@type': 'Organization', name: 'Ассистент', url: 'https://assistent-ai.ru' },
          mainEntityOfPage: `https://assistent-ai.ru/blog/${p.slug}`,
        })
        document.head.appendChild(ld)
      })
      .catch(() => setNotFound(true))
    api.get<PostItem[]>('/api/blog/posts').then(list => setOthers(list.filter(p => p.slug !== slug).slice(0, 3))).catch(() => {})
    window.scrollTo({ top: 0 })
    return () => {
      document.getElementById('blog-jsonld')?.remove()
    }
  }, [slug])

  return (
    <div className="blog-page">
      <header className="blog-header">
        <div className="blog-container blog-header-inner">
          <button className="blog-logo" onClick={() => onNavigate('/')}>
            <span className="blog-logo-mark">A</span><span><b>Ассистент</b></span>
          </button>
          <nav className="blog-nav">
            <button onClick={() => onNavigate('/')}>Главная</button>
            <button onClick={() => onNavigate('/blog')}>Блог</button>
            {/* Поддержка: открывает чат с агентом поддержки */}

            <button className="blog-btn blog-btn-primary" onClick={() => onNavigate(isAuthenticated ? '/' : '/login')}>
              {isAuthenticated ? 'К чату' : 'Начать бесплатно'}
            </button>
          </nav>
        </div>
      </header>

      <main className="blog-article-wrap">
        {notFound ? (
          <div className="blog-container blog-empty" style={{ paddingTop: 60 }}>
            Статья не найдена. <button className="blog-link" onClick={() => onNavigate('/blog')}>Все статьи</button>
          </div>
        ) : !post ? (
          <div className="blog-container" style={{ paddingTop: 40 }}>
            <div className="aai-skeleton" style={{ height: 40, maxWidth: 600, marginBottom: 16 }} />
            <div className="aai-skeleton" style={{ height: 320 }} />
          </div>
        ) : (
          <article className="blog-article">
            <div className="blog-breadcrumbs">
              <button onClick={() => onNavigate('/')}>Главная</button> /{' '}
              <button onClick={() => onNavigate('/blog')}>Блог</button>
            {/* Поддержка: открывает чат с агентом поддержки */}
 /{' '}
              <span>{post.title}</span>
            </div>
            <span className="blog-article-emoji"><IconArticle size={34} /></span>
            <h1>{post.title}</h1>
            <p className="blog-article-desc">{post.description}</p>
            <div className="blog-article-meta">
              <span>{post.published_at || 'Черновик'}</span>
              <span>· {estimateReadMinutes(post.body_md)} мин чтения</span>
              <span>· {post.views} просмотров</span>
            </div>

            <figure className="blog-figure">
              <img src={post.svg} alt={post.title} />
              <figcaption>{post.title}</figcaption>
            </figure>

            <MarkdownBody text={post.body_md} />

            <div className="blog-cta">
              <div>
                <b>DeepSeek ввёл лимиты?</b>
                <p>У нас нет суточных ограничений — 5 сообщений бесплатно каждый день, подписка PRO даёт 400 млн токенов в месяц за 500 ₽ — голос, картинки и поиск входят в этот лимит.</p>
              </div>
              <button className="blog-btn blog-btn-primary" onClick={() => onNavigate(isAuthenticated ? '/' : '/login')}>
                Попробовать
              </button>
            </div>

            {others.length > 0 ? (
              <div className="blog-more">
                <h3>Читайте также</h3>
                <div className="blog-grid">
                  {others.map(o => (
                    <button key={o.id} className="blog-card" onClick={() => onNavigate(`/blog/${o.slug}`)}>
                      <span className="blog-card-art">
                        <img src={o.svg_card} alt="" loading="lazy" width={720} height={400} />
                      </span>
                      <h2>{o.title}</h2>
                      <p>{o.description}</p>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </article>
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
