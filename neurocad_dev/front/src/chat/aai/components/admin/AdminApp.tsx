// src/components/admin/AdminApp.tsx — каркас админ-панели

import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import styles from './AdminApp.module.css'
import { Dashboard } from './pages/Dashboard.js'
import { Clients } from './pages/Clients.js'
import { SeoAnalytics } from './pages/SeoAnalytics.js'
import { Marketing } from './pages/Marketing.js'
import { Articles } from './pages/Articles.js'
import { AutoDev } from './pages/AutoDev.js'
import { Integrations } from './pages/Integrations.js'
import { PaymentsLog } from './pages/PaymentsLog.js'
import { Satellites } from './pages/Satellites.js'
import { Usage } from './pages/Usage.js'
import { Agents } from './pages/Agents.js'
import { MailClient } from './pages/MailClient.js'
import { DevChat } from './pages/DevChat.js'
import {
  IconDashboard, IconUsers, IconChart, IconMegaphone, IconArticle, IconRobot,
  IconLogout, IconMenu, IconX, IconLock, IconWallet, IconMail, IconGlobe,
} from './ui/icons.js'

type Tab = 'dashboard' | 'clients' | 'seo' | 'marketing' | 'articles' | 'integrations' | 'payments' | 'satellites' | 'usage' | 'agents' | 'dev' | 'mail' | 'autodev'

const TABS: { id: Tab; label: string; icon: (p: { size?: number }) => JSX.Element; hint: string }[] = [
  { id: 'dashboard', label: 'Дашборд', icon: IconDashboard, hint: 'Главное' },
  { id: 'clients', label: 'Клиенты', icon: IconUsers, hint: 'CRM' },
  { id: 'seo', label: 'Трафик и SEO', icon: IconChart, hint: 'Аналитика' },
  { id: 'marketing', label: 'Маркетинг', icon: IconMegaphone, hint: 'План' },
  { id: 'articles', label: 'Статьи', icon: IconArticle, hint: 'Блог' },
  { id: 'integrations', label: 'Оплата и входы', icon: IconLock, hint: 'Интеграции' },
  { id: 'payments', label: 'Платежи', icon: IconWallet, hint: 'Деньги' },
  { id: 'satellites', label: 'Спутники', icon: IconGlobe, hint: '30 сайтов' },
  { id: 'usage', label: 'Расходы', icon: IconChart, hint: 'Токены' },
  { id: 'agents', label: 'Агенты', icon: IconRobot, hint: '100 тыс/мес' },
  { id: 'dev', label: 'Разработка', icon: IconRobot, hint: 'Чат + тест' },
  { id: 'mail', label: 'Почта', icon: IconMail, hint: 'Клиент' },
  { id: 'autodev', label: 'Авторазвитие', icon: IconRobot, hint: 'AI-модуль' },
]

type Props = { onNavigate: (path: string) => void; email: string }

export function AdminApp({ onNavigate, email }: Props) {
  const [tab, setTab] = useState<Tab>(() => {
    const saved = localStorage.getItem('aai:admin-tab') as Tab | null
    return saved && TABS.some(t => t.id === saved) ? saved : 'dashboard'
  })
  const [menuOpen, setMenuOpen] = useState(false)
  const [isMobile, setIsMobile] = useState(() => !window.matchMedia('(min-width: 900px)').matches)

  useEffect(() => {
    const q = window.matchMedia('(min-width: 900px)')
    const onChange = () => setIsMobile(!q.matches)
    q.addEventListener('change', onChange)
    return () => q.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    localStorage.setItem('aai:admin-tab', tab)
    setMenuOpen(false)
    // авто-прокрутка мобильной ленты табов к активному разделу
    const bar = document.getElementById('aai-mobile-tabs')
    const active = bar?.querySelector('[aria-selected="true"]') as HTMLElement | null
    if (bar && active) {
      const left = active.offsetLeft - bar.clientWidth / 2 + active.clientWidth / 2
      bar.scrollTo({ left: Math.max(0, left), behavior: 'smooth' })
    }
  }, [tab])

  useEffect(() => {
    document.title = 'Админ-панель — Ассистент'
    return () => { document.title = 'Ассистент' }
  }, [])

  const logout = () => {
    window.location.href = '/auth/logout'
  }

  return (
    <div className={`aai-page ${styles.shell}`}>
      {isMobile ? (
        <header className={styles.mobileBar}>
          <button className={styles.iconBtn} aria-label="Меню" onClick={() => setMenuOpen(true)}>
            <IconMenu size={22} />
          </button>
          <div className={styles.mobileBrand}>
            <span className={styles.logoSm}>A</span>
            <span>Ассистент</span>
          </div>
          <div className={styles.avatar} title={email}>{email.slice(0, 1).toUpperCase()}</div>
        </header>
      ) : null}

      {/* Сайдбар */}
      <aside className={`${styles.sidebar} ${isMobile ? styles.sidebarMobile + (menuOpen ? ' ' + styles.sidebarOpen : '') : ''}`}>
        <div className={styles.brand}>
          <span className={styles.logo}>A</span>
          <div>
            <div className={styles.brandName}>Ассистент</div>
            <div className={styles.brandSub}>Админ-панель</div>
          </div>
          {isMobile ? (
            <button className={styles.iconBtn} style={{ marginLeft: 'auto' }} aria-label="Закрыть" onClick={() => setMenuOpen(false)}>
              <IconX size={20} />
            </button>
          ) : null}
        </div>

        <nav className={styles.nav}>
          {TABS.map(t => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                className={`${styles.navItem} ${tab === t.id ? styles.navActive : ''}`}
                onClick={() => setTab(t.id)}
              >
                <Icon size={19} />
                <span className={styles.navLabel}>{t.label}</span>
                <span className={styles.navHint}>{t.hint}</span>
              </button>
            )
          })}
        </nav>

        <div className={styles.sidebarFoot}>
          <button className={styles.siteLink} onClick={() => onNavigate('/')}>
            <IconChart size={17} /> <span>К чату</span>
          </button>
          <button className={styles.siteLink} onClick={() => onNavigate('/blog')}>
            <IconArticle size={17} /> <span>Блог</span>
          </button>
          <div className={styles.userBox}>
            <div className={styles.avatar}>{email.slice(0, 1).toUpperCase()}</div>
            <div className={styles.userEmail} title={email}>{email}</div>
            <button className={styles.iconBtn} onClick={logout} title="Выйти"><IconLogout size={18} /></button>
          </div>
        </div>
      </aside>

      {isMobile ? (
        <div className={styles.mobileTabs} role="tablist" id="aai-mobile-tabs">
          {TABS.map(t => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={`${styles.mobileTab} ${tab === t.id ? styles.mobileTabActive : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      ) : null}

      {isMobile && menuOpen ? <div className={styles.backdrop} onClick={() => setMenuOpen(false)} /> : null}

      <main className={styles.main}>
        {tab === 'dashboard' && <Dashboard onNavigateTab={setTab} />}
        {tab === 'clients' && <Clients />}
        {tab === 'seo' && <SeoAnalytics />}
        {tab === 'marketing' && <Marketing onOpenArticles={() => setTab('articles')} />}
        {tab === 'articles' && <Articles />}
        {tab === 'integrations' && <Integrations />}
        {tab === 'payments' && <PaymentsLog />}
        {tab === 'satellites' && <Satellites />}
        {tab === 'usage' && <Usage />}
        {tab === 'agents' && <Agents />}
        {tab === 'mail' && <MailClient />}
        {tab === 'dev' && <DevChat />}
        {tab === 'autodev' && <AutoDev />}
      </main>
    </div>
  )
}
