// src/AppWrapper.tsx

import { useEffect, useState } from 'react'
import { AuthScreen } from './components/auth/AuthScreen.js'
import { VerifyEmailScreen } from './components/auth/VerifyEmailScreen.js'
import { ResetPasswordScreen } from './components/auth/ResetPasswordScreen.js'
import { ForgotPasswordScreen } from './components/auth/ForgotPasswordScreen.js'
import { LegalPage } from './components/legal/LegalPage.js'
import { PartnerPage } from './components/partner/PartnerPage.js'
import TokensPage from './components/landing/TokensPage.js'
import NotDeepSeek from './components/landing/NotDeepSeek.js'
import ChatGptPage from './components/landing/ChatGptPage.js'
import DeepSeekPage from './components/landing/DeepSeekPage.js'
import RoleplayPage from './components/landing/RoleplayPage.js'
import { Requisites } from './components/legal/Requisites.js'
import { POLICY_TEXT, RULES_TEXT } from './components/legal/LegalContent.js'
import { LandingPage } from './components/landing/LandingPage.js'
import { BlogList } from './components/blog/BlogList.js'
import { BlogPostView } from './components/blog/BlogPostView.js'
import { AdminApp } from './components/admin/AdminApp.js'
import { App } from './app/App.js'

type PublicRoute =
  | { kind: 'landing' }
  | { kind: 'auth' }
  | { kind: 'policy' }
  | { kind: 'rules' }
  | { kind: 'requisites' }
  | { kind: 'partners' }
  | { kind: 'tokens' }
  | { kind: 'register' }
  | { kind: 'chat' }
  | { kind: 'notdeepseek' }
  | { kind: 'chatgpt' }
  | { kind: 'deepseek' }
  | { kind: 'roleplay' }
  | { kind: 'verify' }
  | { kind: 'reset' }
  | { kind: 'forgot' }
  | { kind: 'blog' }
  | { kind: 'post'; slug: string }
  | { kind: 'admin' }
  | null

const parsePath = (path: string): PublicRoute => {
  if (path === '/') return { kind: 'landing' }
  if (path === '/login' || path === '/auth') return { kind: 'auth' }
  if (path === '/policy') return { kind: 'policy' }
  if (path === '/rules') return { kind: 'rules' }
  if (path === '/requisites') return { kind: 'requisites' }
  if (path === '/partners') return { kind: 'partners' }
  if (path === '/tokens') return { kind: 'tokens' }
  if (path === '/register' || path === '/signup') return { kind: 'register' }
  if (path === '/chat') return { kind: 'chat' }
  if (path === '/not-deepseek' || path === '/notdeepseek') return { kind: 'notdeepseek' }
  if (path === '/chatgpt' || path === '/analog-chatgpt') return { kind: 'chatgpt' }
  if (path === '/deepseek' || path === '/deepseek-limits') return { kind: 'deepseek' }
  if (path === '/roleplay' || path === '/rolit') return { kind: 'roleplay' }
  if (path === '/verify') return { kind: 'verify' }
  if (path === '/reset-password') return { kind: 'reset' }
  if (path === '/forgot' || path === '/forgot-password') return { kind: 'forgot' }
  if (path === '/blog' || path === '/blog/') return { kind: 'blog' }
  if (path.startsWith('/blog/')) return { kind: 'post', slug: path.slice('/blog/'.length) }
  if (path === '/admin' || path.startsWith('/admin/')) return { kind: 'admin' }
  return null
}

export function AppWrapper() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null)
  const [me, setMe] = useState<{ is_superuser: boolean; email: string } | null>(null)
  const [currentPath, setCurrentPath] = useState(window.location.pathname)

  const checkAuth = () => {
    fetch('/api/me/status')
      .then(res => {
        if (res.ok) {
          return res.json().then(data => {
            setIsAuthenticated(true)
            setMe({ is_superuser: !!data.is_superuser, email: data.email })
          })
        }
        setIsAuthenticated(false)
        setMe(null)
        return undefined
      })
      .catch(() => { setIsAuthenticated(false) })
  }

  // Партнёрская программа: если пришёл по ?ref=<код>, запоминаем на 30 дней.
  // При регистрации код уйдёт на сервер и клиент закрепится за партнёром.
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search)
      const ref = (params.get('ref') || '').trim().toLowerCase()
      if (ref && /^[a-z0-9]{4,16}$/.test(ref)) {
        document.cookie = `ref_code=${ref}; path=/; max-age=${60 * 60 * 24 * 30}; SameSite=Lax`
      }
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    checkAuth()
  }, [])

  // Разрешаем прокрутку страницы, кроме самого чата.
  // data-scroll-layout на <html> отключает мобильную «фиксацию» корня,
  // из-за которой блог и статьи не прокручивались вниз.
  useEffect(() => {
    const route = parsePath(currentPath)
    const isAppScreen = isAuthenticated === true && route === null
    // Атрибут data-scroll-layout управляется синхронно в рендере:
    // после входа компонент перерисовывается, и атрибут снимается.
    if (!isAppScreen) {
      document.documentElement.setAttribute('data-scroll-layout', '')
    }
    if (isAppScreen) {
      document.body.style.overflow = 'hidden'
      document.documentElement.style.overflow = 'hidden'
    } else {
      // Публичные страницы: прокручивает сам документ (html), а не body.
      // Если оставить на body overflow: auto при большой высоте, body
      // становится контейнером прокрутки и position: sticky у шапки
      // перестаёт работать — шапка уезжает вверх.
      document.body.style.overflow = 'visible'
      document.documentElement.style.overflow = 'auto'
    }
  }, [isAuthenticated, currentPath])

  useEffect(() => {
    const handlePopState = () => setCurrentPath(window.location.pathname)
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const navigateTo = (path: string) => {
    window.history.pushState({}, '', path)
    setCurrentPath(path)
    window.scrollTo({ top: 0 })
  }

  const route = parsePath(currentPath)

  // ——— Публичные страницы ———
  if (route?.kind === 'policy') {
    return <LegalPage title="Политика обработки персональных данных" content={POLICY_TEXT} onBack={() => navigateTo('/')} />
  }
  if (route?.kind === 'requisites') {
    return <Requisites onNavigate={navigateTo} />
  }
  if (route?.kind === 'partners') {
    return <PartnerPage onNavigate={navigateTo} isAuthenticated={isAuthenticated === true} />
  }
  if (route?.kind === 'roleplay') {
    return (
      <RoleplayPage
        onStart={() => navigateTo(isAuthenticated === true ? '/' : '/chat')}
        onPricing={() => navigateTo(isAuthenticated === true ? '/' : '/chat')}
      />
    )
  }
  if (route?.kind === 'deepseek') {
    return (
      <DeepSeekPage
        onStart={() => navigateTo(isAuthenticated === true ? '/' : '/chat')}
        onPricing={() => navigateTo(isAuthenticated === true ? '/' : '/chat')}
      />
    )
  }
  if (route?.kind === 'chatgpt') {
    return (
      <ChatGptPage
        onStart={() => navigateTo(isAuthenticated === true ? '/' : '/chat')}
        onPricing={() => navigateTo(isAuthenticated === true ? '/' : '/chat')}
      />
    )
  }
  if (route?.kind === 'notdeepseek') {
    return <NotDeepSeek onBack={() => navigateTo('/')} />
  }
  if (route?.kind === 'tokens') {
    return (
      <TokensPage
        // вошёл — сразу в чат, нет — на экран входа
        onStart={() => navigateTo(isAuthenticated === true ? '/' : '/chat')}
        onPricing={() => navigateTo(isAuthenticated === true ? '/' : '/chat')}
      />
    )
  }
  if (route?.kind === 'rules') {
    return <LegalPage title="Правила использования сервиса" content={RULES_TEXT} onBack={() => navigateTo('/')} />
  }
  if (route?.kind === 'verify') {
    return <VerifyEmailScreen onSuccess={() => navigateTo('/')} />
  }
  if (route?.kind === 'reset') {
    return <ResetPasswordScreen onSuccess={() => navigateTo('/')} />
  }
  if (route?.kind === 'forgot') {
    return <ForgotPasswordScreen onNavigate={navigateTo} />
  }
  if (route?.kind === 'blog') {
    return (
      <>
        <BlogList onNavigate={navigateTo} isAuthenticated={isAuthenticated === true} />
        {/* чат поддержки временно скрыт: налезал на «Отправить» на телефоне */}
      </>
    )
  }
  if (route?.kind === 'post') {
    return (
      <>
        <BlogPostView slug={route.slug} onNavigate={navigateTo} isAuthenticated={isAuthenticated === true} />
        {/* чат поддержки временно скрыт: налезал на «Отправить» на телефоне */}
      </>
    )
  }
  if (route?.kind === 'admin') {
    if (isAuthenticated === null) return <FullScreenLoading />
    if (!isAuthenticated) {
      return (
        <AuthScreen
          onLoginSuccess={() => {
            // после логина чат живёт на корне; снимаем режим прокрутки
            // и переходим на главную, иначе остаёмся на /admin без админа
            document.documentElement.removeAttribute('data-scroll-layout')
            checkAuth()
            navigateTo('/')
          }}
          onNavigate={navigateTo}
          initialMode="login"
        />
      )
    }
    if (!me?.is_superuser) {
      return (
        <div className="aai-centered-page">
          <div className="aai-message-card">
            <h1>Доступ запрещён</h1>
            <p>Эта страница доступна только администратору.</p>
            <button className="aai-btn aai-btn-primary" onClick={() => navigateTo('/')}>На главную</button>
          </div>
        </div>
      )
    }
    return <AdminApp onNavigate={navigateTo} email={me?.email || ''} />
  }
  if (route?.kind === 'auth') {
    if (isAuthenticated === true) return <App />
    // На странице входа тоже нужна поддержка: проблема со входом —
    // самая частая и самая обидная.
    return (
      <>
        <AuthScreen onLoginSuccess={() => { checkAuth(); navigateTo('/') }} onNavigate={navigateTo} initialMode="login" />
        {/* чат поддержки временно скрыт: налезал на «Отправить» на телефоне */}
      </>
    )
  }

  // ——— Чат ———
  if (isAuthenticated === null) return <FullScreenLoading />
  if (!isAuthenticated) {
    // /register и /signup — сразу экран регистрации, без лендинга.
    if (route?.kind === 'register') {
      return (
        <AuthScreen
          onLoginSuccess={() => { checkAuth(); navigateTo('/') }}
          onNavigate={navigateTo}
          initialMode="register"
        />
      )
    }
    // /chat — гостевой режим: 3 сообщения без регистрации.
    // Человек из рекламы сразу пробует продукт, а не упирается в форму.
    if (route?.kind === 'chat') {
      return (
        <>
          <App />
          {/* чат поддержки временно скрыт: налезал на «Отправить» на телефоне */}
        </>
      )
    }
    // Корень: лендинг с оффером. Вход — /login.
    // Чат поддержки нужен именно здесь: человек ещё не зарегистрирован,
    // но проблема уже есть: ему должно быть куда написать.
    return (
      <>
        <LandingPage onNavigate={navigateTo} />
        {/* чат поддержки временно скрыт: налезал на «Отправить» на телефоне */}
      </>
    )
  }
  // Чат: страница не прокручивается, высота фиксируется по окну.
  // Делаем это синхронно в рендере — надёжнее, чем ждать эффект.
  if (document.documentElement.hasAttribute('data-scroll-layout')) {
    document.documentElement.removeAttribute('data-scroll-layout')
  }
  // Поддержка нужна и в чате: пользователь видит ссылку в меню,
  // и событие open-support должно кого-то найти.
  return (
    <>
      <App />
      {/* Чат поддержки СКРЫТ по требованию владельца */}
    </>
  )
}

function FullScreenLoading() {
  return (
    <div className="aai-centered-page">
      <div className="aai-spinner" aria-label="Загрузка" />
    </div>
  )
}
