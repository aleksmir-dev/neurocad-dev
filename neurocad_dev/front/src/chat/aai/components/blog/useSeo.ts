// src/components/blog/useSeo.ts — управление title/canonical/meta для SPA-страниц

import { useEffect } from 'react'

/** Устанавливает title, canonical и (опционально) description, очищая за собой. */
export function useSeo(opts: { title: string; description?: string; path: string; image?: string }) {
  useEffect(() => {
    const prevTitle = document.title
    document.title = opts.title

    const setMeta = (attr: 'name' | 'property', key: string, content: string, id: string) => {
      let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null
      if (!el) {
        el = document.createElement('meta')
        el.setAttribute(attr, key)
        el.setAttribute('data-aai-seo', id)
        document.head.appendChild(el)
      }
      el.setAttribute('content', content)
    }

    let canonical = document.querySelector("link[rel='canonical']") as HTMLLinkElement | null
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      canonical.setAttribute('data-aai-seo', 'canonical')
      document.head.appendChild(canonical)
    }
    canonical.href = `https://assistent-ai.ru${opts.path}`

    if (opts.description) {
      setMeta('name', 'description', opts.description, 'description')
      setMeta('property', 'og:description', opts.description, 'og-desc')
    }
    setMeta('property', 'og:title', opts.title, 'og-title')
    setMeta('property', 'og:url', `https://assistent-ai.ru${opts.path}`, 'og-url')
    if (opts.image) {
      const abs = opts.image.startsWith('http') ? opts.image : `https://assistent-ai.ru${opts.image}`
      setMeta('property', 'og:image', abs, 'og-image')
      setMeta('name', 'twitter:image', abs, 'tw-image')
    }

    return () => {
      document.title = prevTitle
    }
  }, [opts.title, opts.description, opts.path, opts.image])
}
