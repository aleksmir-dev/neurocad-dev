// src/components/session/SessionView.tsx

import clsx from 'clsx'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import type { Session } from '../../services/chat/types.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MessageList } from '../messages/MessageList.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './SessionView.module.css'

/** Session view: header (mobile top bar) + message list, input sticks to bottom */
export const SessionView = ({
  session,
  streaming,
  siderCollapsed,
  showHeader = true,
}: {
  session: Session
  streaming: boolean
  siderCollapsed: boolean
  showHeader?: boolean
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const title = session.title || t('untitledChat')
  return (
    <div className={styles.view}>
      {showHeader ? (
        isMobile ? (
          <MobileHeader title={title} />
        ) : (
          <div className={styles.header}>
            <div className={clsx(styles.title, siderCollapsed && styles.withCollapsedSider)}>
              {title}
            </div>
          </div>
        )
      ) : null}
      <MessageList
        session={session}
        streaming={streaming}
        footer={
          <div className={styles.inputContainer}>
            <ChatInput sessionId={session.id} />
            <div className={styles.caveat}>{t('contentCaveat')}</div>
          </div>
        }
      />
    </div>
  )
}