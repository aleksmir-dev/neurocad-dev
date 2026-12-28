// src/components/messages/MessageList.tsx

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import {
  buildMessageVersions,
  getVisibleMessages,
  type MessageVersions,
} from '../../services/chat/branches.js'
import { selectMessageVersion } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { closeSearchPanel } from '../search/searchPanelState.js'
import { AssistantMessage } from './AssistantMessage.js'
import { ScrollToBottomContext } from './scrollContext.js'
import { UserMessage } from './UserMessage.js'
import type { Message } from '../../services/chat/types.js'
import { IconChevronRightOutline14 } from '../base/icons.js'
import styles from './MessageList.module.css'

/**
 * Shared retry entry for failed attachment uploads across the session, covering current question and historical messages.
 * On click, it re-uploads the attachment and requests again based on the failed answer.
 */
const getUploadRetryId = (messages: Message[], streaming: boolean) => {
  const last = messages.at(-1)
  return !streaming &&
    last?.role === 'assistant' &&
    last.status === 'error' &&
    last.error?.kind === 'upload' &&
    last.error.retryable
    ? last.id
    : null
}

/** Distance to bottom threshold to consider "at bottom"; follows when streaming content grows */
const STICKY_THRESHOLD = 40
const EMPTY_VERSIONS: MessageVersions = { ids: [], index: -1 }

export const MessageList = ({
  session,
  streaming,
  footer,
}: {
  session: Session
  streaming: boolean
  footer: React.ReactNode
}) => {
  const isMobile = useIsMobile()
  // индексация базы знаний перед ответом: показать статус, чтобы не казалось, что зависло
  const [indexing, setIndexing] = useState(false)
  useEffect(() => {
    const onIdx = (e: Event) => {
      const on = Boolean((e as CustomEvent).detail)
      if (on) setIndexing(true)
    }
    window.addEventListener('nc-knowledge-indexing', onIdx)
    return () => window.removeEventListener('nc-knowledge-indexing', onIdx)
  }, [])
  // пришёл ответ (streaming завершился) — статус больше не нужен
  useEffect(() => {
    if (!streaming) setIndexing(false)
  }, [streaming])
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const stickyRef = useRef(true)
  const scrollTopRef = useRef(0)
  const restoreScrollRef = useRef<{ messageId: string; top: number } | null>(null)
  const messages = getVisibleMessages(session)
  
  // Состояние для отображения кнопок скролла
  const [showTopBtn, setShowTopBtn] = useState(false)
  const [showBottomBtn, setShowBottomBtn] = useState(false)

  const [previousVersions, setPreviousVersions] = useState(() =>
    buildMessageVersions(session, new Map())
  )
  const versions = useMemo(
    () => buildMessageVersions(session, previousVersions),
    [session, previousVersions]
  )
  if (versions !== previousVersions) {
    setPreviousVersions(versions)
  }
  const lastMessageId = messages.at(-1)?.id

  const scrollToTop = () => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
      scrollTopRef.current = el.scrollHeight
      stickyRef.current = true
    }
  }, [])

  // Keep following current stickiness when content, keyboard, or input height changes.
  useLayoutEffect(() => {
    const content = contentRef.current
    const scroll = scrollRef.current
    if (!content || !scroll) {
      return
    }
    const observer = new ResizeObserver(() => {
        if (stickyRef.current) {
            scroll.scrollTop = scroll.scrollHeight
        }
    })
    observer.observe(content)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [isMobile])

  // After switching versions, keep the selector in place to avoid answer length changes causing the action area to jump out of view.
  useLayoutEffect(() => {
    const anchor = restoreScrollRef.current
    const scroll = scrollRef.current
    if (anchor && scroll) {
      const switcher = scroll.querySelector<HTMLElement>(
        `[data-message-version="${CSS.escape(anchor.messageId)}"]`
      )
      if (switcher) {
        scroll.scrollTop += switcher.getBoundingClientRect().top - anchor.top
      }
      restoreScrollRef.current = null
      return
    }
    stickyRef.current = true
    if(scroll) {
        scroll.scrollTop = scroll.scrollHeight
        scrollTopRef.current = scroll.scrollTop
    }
  }, [session.id, lastMessageId])

  useEffect(closeSearchPanel, [session.id, lastMessageId])

  const selectVersion = useCallback(
    (messageId: string, anchorTop: number) => {
      if (streaming) {
        return
      }
      restoreScrollRef.current = { messageId, top: anchorTop }
      stickyRef.current = false
      closeSearchPanel()
      selectMessageVersion(session.id, messageId)
    },
    [session.id, streaming]
  )

  // Switch scroll layer across mobile breakpoints while preserving input and current reading position.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    if (stickyRef.current) {
        el.scrollTop = el.scrollHeight
    } else {
      el.scrollTop = scrollTopRef.current
    }
    const onScroll = () => {
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_THRESHOLD
      const nearTop = el.scrollTop < 100
      
      if (nearBottom) {
        stickyRef.current = true
      } else if (el.scrollTop < scrollTopRef.current) {
        stickyRef.current = false
      }
      
      setShowTopBtn(!nearTop)
      setShowBottomBtn(!nearBottom && el.scrollHeight > el.clientHeight)
      
      scrollTopRef.current = el.scrollTop
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    onScroll() // Инициализация при монтировании
    return () => el.removeEventListener('scroll', onScroll)
  }, [isMobile])

  const lastIndex = messages.length - 1
  const uploadRetryId = getUploadRetryId(messages, streaming)
  return (
    <ScrollToBottomContext.Provider value={scrollToBottom}>
      <div ref={isMobile ? undefined : scrollRef} className={styles.container}>
        <div ref={isMobile ? scrollRef : undefined} className={styles.scroll}>
          <div ref={contentRef} className={styles.column}>
            {indexing && streaming ? (
              <div className={styles.indexingNote} role="status" aria-live="polite" style={{ padding: '10px 4px', fontSize: 13, opacity: 0.8 }}>
                ⏳ Индексирую базу знаний… Это может занять несколько секунд.
              </div>
            ) : null}
            {messages.map((message, index) =>
              message.role === 'user' ? (
                <UserMessage
                  key={message.id}
                  sessionId={session.id}
                  message={message}
                  retryUploadId={uploadRetryId}
                  isFirst={index === 0}
                  isLast={index === lastIndex || index === lastIndex - 1}
                  busy={streaming}
                  versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                  onSelectVersion={selectVersion}
                />
              ) : (
                <AssistantMessage
                  key={message.id}
                  sessionId={session.id}
                  message={message}
                  isLast={index === lastIndex}
                  streaming={streaming && index === lastIndex}
                  busy={streaming}
                  versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                  onSelectVersion={selectVersion}
                />
              )
            )}
          </div>
        </div>
        
        {/* Кнопки быстрого скролла */}
        <div className={styles.scrollButtons}>
            {showTopBtn && (
                <button type="button" className={styles.scrollBtn} onClick={scrollToTop} title="Наверх">
                    <span style={{ display: "inline-flex", transform: "rotate(-90deg)" }}><IconChevronRightOutline14 /></span>
                </button>
            )}
            {showBottomBtn && (
                <button type="button" className={styles.scrollBtn} onClick={scrollToBottom} title="Вниз">
                    <span style={{ display: "inline-flex", transform: "rotate(90deg)" }}><IconChevronRightOutline14 /></span>
                </button>
            )}
        </div>

        {footer}
      </div>
    </ScrollToBottomContext.Provider>
  )
}