// src/components/blog/md.tsx — минимальный безопасный рендерер Markdown для блога.
// Поддерживает: заголовки, абзацы, списки, цитаты, код, жирный/курсив, ссылки.

import { Fragment, type ReactNode } from 'react'

type Block =
  | { type: 'h'; level: number; text: string }
  | { type: 'p'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'quote'; text: string }
  | { type: 'code'; lang: string; code: string }
  | { type: 'hr' }

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = []
  // inline-код, жирный, курсив, ссылки — по очереди через регэкспы
  const rx = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(\[[^\]]+\]\([^)]+\))/g
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = rx.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const tok = m[0]
    const key = `${keyBase}-${i++}`
    if (tok.startsWith('`')) {
      out.push(<code key={key} className="blog-inline-code">{tok.slice(1, -1)}</code>)
    } else if (tok.startsWith('**')) {
      out.push(<strong key={key}>{tok.slice(2, -2)}</strong>)
    } else if (tok.startsWith('[')) {
      const mm = /\[([^\]]+)\]\(([^)]+)\)/.exec(tok)
      if (mm) {
        const href = mm[2]
        const safe = /^(https?:\/\/|\/|mailto:)/.test(href)
        out.push(
          safe
            ? <a key={key} href={href} rel="noopener noreferrer" target={href.startsWith('http') ? '_blank' : undefined}>{mm[1]}</a>
            : <span key={key}>{mm[1]}</span>,
        )
      }
    } else if (tok.startsWith('*')) {
      out.push(<em key={key}>{tok.slice(1, -1)}</em>)
    }
    last = m.index + tok.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function parse(md: string): Block[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const blocks: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }

    if (line.startsWith('```')) {
      const lang = line.slice(3).trim()
      const buf: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('```')) { buf.push(lines[i]); i++ }
      i++
      blocks.push({ type: 'code', lang, code: buf.join('\n') })
      continue
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) {
      blocks.push({ type: 'h', level: h[1].length, text: h[2] })
      i++; continue
    }
    if (/^[-*]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) { items.push(lines[i].replace(/^[-*]\s+/, '')); i++ }
      blocks.push({ type: 'ul', items })
      continue
    }
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) { items.push(lines[i].replace(/^\d+\.\s+/, '')); i++ }
      blocks.push({ type: 'ol', items })
      continue
    }
    if (line.startsWith('>')) {
      const buf: string[] = []
      while (i < lines.length && lines[i].startsWith('>')) { buf.push(lines[i].replace(/^>\s?/, '')); i++ }
      blocks.push({ type: 'quote', text: buf.join(' ') })
      continue
    }
    if (/^---+$/.test(line.trim())) {
      blocks.push({ type: 'hr' }); i++; continue
    }
    const buf: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|[-*]\s|\d+\.\s|>|```)/.test(lines[i])) {
      buf.push(lines[i]); i++
    }
    blocks.push({ type: 'p', text: buf.join(' ') })
  }
  return blocks
}

export function MarkdownBody({ text }: { text: string }) {
  const blocks = parse(text)
  return (
    <div className="blog-md">
      {blocks.map((b, idx) => {
        switch (b.type) {
          case 'h': {
            const level = Math.min(4, b.level + 1) as 2 | 3 | 4 | 5
            const Tag = `h${level}` as 'h2' | 'h3' | 'h4' | 'h5'
            return <Tag key={idx}>{inline(b.text, `h${idx}`)}</Tag>
          }
          case 'p':
            return <p key={idx}>{inline(b.text, `p${idx}`)}</p>
          case 'ul':
            return <ul key={idx}>{b.items.map((it, j) => <li key={j}>{inline(it, `u${idx}${j}`)}</li>)}</ul>
          case 'ol':
            return <ol key={idx}>{b.items.map((it, j) => <li key={j}>{inline(it, `o${idx}${j}`)}</li>)}</ol>
          case 'quote':
            return <blockquote key={idx}>{inline(b.text, `q${idx}`)}</blockquote>
          case 'code':
            return <pre key={idx} className="blog-code"><code>{b.code}</code></pre>
          case 'hr':
            return <hr key={idx} />
          default:
            return <Fragment key={idx} />
        }
      })}
    </div>
  )
}

export const estimateReadMinutes = (text: string) => Math.max(1, Math.round(text.split(/\s+/).length / 180))
