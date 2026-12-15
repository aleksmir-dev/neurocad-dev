// src/components/admin/api.ts — тонкий клиент к админ-API

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    ...init,
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const data = await res.json()
      detail = data.detail || detail
    } catch {
      /* ignore */
    }
    throw new ApiError(detail, res.status)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body ?? {}) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
}

// ——— Типы ———
export type Summary = {
  range: { days: number; from: string; to: string }
  views: number
  views_prev: number
  views_growth: number | null
  uniques: number
  sessions: number
  registrations: number
  guests: number
  registrations_prev: number
  regs_growth: number | null
  reg_conversion: number
  cost_per_registration: number | null
  users: { total: number; pro: number; active_7d: number; verified: number; pro_share: number }
  content: { published_posts: number; chats: number }
  promos_left: number
}

export type TimeseriesPoint = { date: string; views: number; uniques: number; registrations: number }
export type SourceRow = { source: string; views: number; uniques: number; share: number }
export type PageRow = { path: string; views: number; uniques: number; avg_ms: number }
export type TechData = { devices: { name: string; views: number }[]; browsers: { name: string; views: number }[]; os: { name: string; views: number }[] }
export type GeoData = { countries: { name: string; views: number }[]; cities: { name: string; views: number }[] }
export type FunnelStep = { key: string; label: string; value: number; rate: number }
export type LandingRow = { landing: string; sessions: number; registrations: number; conversion: number }

export type Client = {
  id: number
  email: string
  plan: 'free' | 'pro'
  pro_until: string | null
  pro_days_left: number
  is_active: boolean
  is_verified: boolean
  is_superuser: boolean
  messages_today: number
  messages: number
  created_at: string | null
  last_login_at: string | null
  note: string
  signup_source: string
  source_display: string
  chats: number
  last_chat_ts: number | null
}

export type ClientsResponse = {
  items: Client[]
  total: number
  stats: { all: number; pro: number; free: number; blocked: number; unverified: number }
}

export type MarketingTask = {
  id: number
  plan_id: number
  phase: string
  order: number
  title: string
  description: string
  channel: string
  priority: number
  est_minutes: number
  done: boolean
  done_at: string | null
  result_note: string
  metric_leads: number
  metric_cost: number
  source?: string
}

export type MarketingPlan = {
  plan: {
    id: number
    title: string
    goal: string
    budget: number
    starts_at: string
    ends_at: string
    is_active: boolean
  }
  phases: { name: string; tasks: MarketingTask[] }[]
  progress: {
    done: number
    total: number
    percent: number
    remaining_minutes: number
    remaining_hours: number
    spent: number
    budget_left: number
    leads: number
    cost_per_lead: number | null
    published_posts: number
  }
}

export type BlogPost = {
  id: number
  slug: string
  title: string
  description: string
  keywords: string
  status: 'draft' | 'published'
  source: string
  topic: string
  cover_emoji: string
  views: number
  created_at: string
  published_at: string | null
  url: string
  body_md?: string
}

export type AutoTask = {
  id: number
  title: string
  description: string
  category: string
  status: 'backlog' | 'queued' | 'running' | 'review' | 'done' | 'failed' | 'rejected'
  priority: number
  source: string
  branch: string
  summary: string
  diff_stat: string
  log: string
  created_at: string
  started_at: string | null
  finished_at: string | null
  running: boolean
}

export const CHANNELS: Record<string, { label: string; color: string; badge: string }> = {
  seo: { label: 'SEO / Поиск', color: 'var(--aai-accent)', badge: 'aai-badge-accent' },
  vk: { label: 'ВКонтакте', color: '#4a7fd4', badge: 'aai-badge-accent' },
  content: { label: 'Контент', color: 'var(--aai-purple)', badge: 'aai-badge-purple' },
  crm: { label: 'Клиенты', color: 'var(--aai-green)', badge: 'aai-badge-pro' },
  growth: { label: 'Рост', color: 'var(--aai-amber)', badge: 'aai-badge-warn' },
}

export const fmtNum = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : n.toLocaleString('ru-RU')

export const growthLabel = (g: number | null) => {
  if (g === null) return '—'
  const sign = g > 0 ? '+' : ''
  return `${sign}${g}%`
}
