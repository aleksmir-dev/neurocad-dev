// src/components/session/Welcome.tsx

import { useEffect, useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MobileHeader } from './MobileHeader.js'
import { activeModuleAgent, subscribeModuleAgent, type ModuleAgent } from '../../../../lib/moduleAgent.js'

const chromeHidden = (): boolean =>
  (globalThis as { __neurocadChatChrome__?: boolean }).__neurocadChatChrome__ === false

import styles from './Welcome.module.css'

/**
 * Приветствие под источник перехода.
 *
 * Человек, пришедший с рекламы про ролевые или про лимиты DeepSeek,
 * должен увидеть знакомую тему в первой строке — иначе он не понимает,
 * «то ли это место», и уходит.
 *
 * Источник берём из пути, с которого открыли чат: лендинги пишут его
 * в sessionStorage перед переходом, обычный /chat — ничего не пишет.
 */
const GREETINGS: Record<string, { ru: string; hint?: string }> = {
  roleplay: {
    ru: 'Здесь можно ролить: опишите героя, и история пойдёт сама.',
    hint: 'Начните с карточки персонажа — кто он, где вы, что только что случилось.',
  },
  deepseek: {
    ru: 'Здесь DeepSeek без дневных квот. Чем займёмся?',
    hint: 'Можно загрузить PDF или продиктовать вопрос голосом.',
  },
}

function readSource(): string {
  try {
    return sessionStorage.getItem('chatSource') || ''
  } catch {
    return ''
  }
}

/**
 * Приветствие экземпляра модуля (агент зависит от экземпляра, а не от модуля):
 * пока открыт экран посадочной — приветствие берётся из агента этой карточки.
 */
function useAgent(): ModuleAgent | null {
  const [agent, setAgent] = useState<ModuleAgent | null>(() => activeModuleAgent())
  useEffect(() => {
    const sync = () => setAgent(activeModuleAgent())
    sync()
    return subscribeModuleAgent(sync)
  }, [])
  return agent
}

/** New conversation: greeting + input. Centered on desktop; input sticks to bottom on mobile */
export const Welcome = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const source = readSource()
  const agent = useAgent()
  // гость (чат техподдержки, без входа) — своё приветствие вместо «личного ассистента»
  const isGuest = (globalThis as { __neurocadChatGuest__?: boolean }).__neurocadChatGuest__ === true
  const supportGreeting = isGuest && !agent
    ? 'Здравствуйте! Я — ИИ-ассистент техподдержки Нейрокад. Спросите что угодно о сервисе, тарифах или настройке — отвечу по документации.'
    : undefined
  const custom = agent?.greeting || GREETINGS[source]?.ru || supportGreeting
  const hint = agent?.hint || GREETINGS[source]?.hint

  return (
    <div className={styles.container}>
      {isMobile && !chromeHidden() ? <MobileHeader /> : null}
      <div className={styles.welcome}>
        <div className={styles.hero}>
          <div className={styles.greeting}>
            {custom || t('welcomeMessageChat250808')}
          </div>
          {hint ? <div className={styles.hint}>{hint}</div> : null}
        </div>
        <div className={styles.inputDock}>
          <ChatInput sessionId={null} />
          {isMobile ? <div className={styles.caveat}>{t('contentCaveat')}</div> : null}
        </div>
      </div>
    </div>
  )
}
