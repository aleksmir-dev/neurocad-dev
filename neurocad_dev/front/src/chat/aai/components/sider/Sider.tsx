// src/components/sider/Sider.tsx

import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { IconPanelLeftOutline16, NewChatIcon } from '../base/icons.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { groupSessions } from '../../services/chat/sessionGroups.js'
import { newChat, removeSession, useChatStore } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionItem } from './SessionItem.js'
import styles from './Sider.module.css'
import { SubscriptionModal } from '../subscription/SubscriptionModal.js'
import { AdminModal } from '../admin/AdminModal.js'

export const Sider = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const [now, setNow] = useState(Date.now)
  const groups = useMemo(() => groupSessions(sessions, now, t), [sessions, now, t])
  const [deleting, setDeleting] = useState<SessionSummary | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  
  const [isSubOpen, setIsSubOpen] = useState(false)
  const [isAdminOpen, setIsAdminOpen] = useState(false)
  const [userStatus, setUserStatus] = useState<{
    plan: string
    is_superuser: boolean
    gift?: boolean
    days_left?: number | null
  } | null>(null)

  useEffect(() => {
    fetch('/api/me/status')
      .then(res => res.json())
      .then(data => setUserStatus(data))
      .catch(() => {})
  }, [isSubOpen])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  const isPro = userStatus?.plan === 'pro'
  const isSuperuser = userStatus?.is_superuser

  const handleLogout = () => {
    localStorage.clear()
    window.location.href = '/auth/logout'
  }

  const handleSettingsClick = () => {
    if (isSuperuser) {
      setIsAdminOpen(true)
    } else {
      openSettings('general')
    }
  }

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      <div className={styles.top}>
        <div className={styles.appName}>{t('appName')}</div>
        <IconButton
          size="m"
          icon={<IconPanelLeftOutline16 />}
          tooltip={t('collapseSiderbarButton')}
          tooltipPlacement="bottom"
          onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
        />
      </div>
      
      <button
        type="button"
        className={styles.newChat}
        onClick={() => {
          newChat()
          closeMobileSider()
        }}
      >
        <span className={styles.newChatIcon}>
          <NewChatIcon />
        </span>
        {t('newChat')}
      </button>
      
      <div className={styles.listWrap}>
        <div className={styles.list}>
          {groups.map((group) => (
            <div key={group.key} className={styles.section}>
              <div className={styles.sectionHeader}>{group.label}</div>
              {group.sessions.map((session) => (
                <SessionItem
                  key={session.id}
                  session={session}
                  active={session.id === activeId}
                  onDelete={() => setDeleting(session)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      
      {/* Нижний блок */}
      <div className={styles.bottom}>
        {/* Статьи и инструкции — открытая точка входа в блог */}
        <a className={styles.settings} href="/blog">
          <span className={styles.settingsIcon}>📚</span>
          <span className={styles.settingsLabel}>Статьи и инструкции</span>
        </a>

        {/* Подарок Pro: предупреждаем заранее, чтобы окончание
            недели не стало неожиданностью */}
        {isPro && userStatus?.gift ? (
          <button
            type="button"
            className={styles.giftBanner}
            onClick={() => setIsSubOpen(true)}
          >
            <span className={styles.giftTitle}>
              🎁 Pro в подарок
              {typeof userStatus.days_left === 'number'
                ? ` — ${userStatus.days_left} дн.`
                : ''}
            </span>
            <span className={styles.giftNote}>Продлить за 500 ₽</span>
          </button>
        ) : null}


        <button type="button" className={styles.settings} onClick={() => setIsSubOpen(true)}>
          <span className={styles.settingsIcon}>⭐</span>
          <span className={styles.settingsLabel}>{isPro ? 'Тариф: Pro' : 'Тариф: Free'}</span>
        </button>

        {/* Партнёрская программа скрыта: сначала смотрим реальные
            расходы без привлечения партнёров */}

        {/* Чат в мессенджере MAX — те же диалоги, но с телефона */}
        <a
          className={styles.settings}
          href="https://max.ru/se14703896_bot"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className={styles.settingsIcon}>📱</span>
          <span className={styles.settingsLabel}>Чат в MAX</span>
        </a>

        <button type="button" className={styles.settings} onClick={handleSettingsClick}>
          <span className={styles.settingsIcon}>⚙️</span>
          <span className={styles.settingsLabel}>Настройки</span>
        </button>

        <button type="button" className={styles.settings} onClick={handleLogout} style={{ color: '#e04a4a' }}>
          <span className={styles.settingsIcon}>🚪</span>
          <span className={styles.settingsLabel}>Выйти</span>
        </button>
      </div>
      
      {deleting ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!deletePending) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    if (await removeSession(deleting.id)) {
                      setDeleting(null)
                    } else {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteSessionWithFilesDescription')}
        </Modal>
      ) : null}

      <SubscriptionModal 
        isOpen={isSubOpen} 
        onClose={() => setIsSubOpen(false)} 
      />
      
      <AdminModal 
        isOpen={isAdminOpen}
        onClose={() => setIsAdminOpen(false)}
      />

    </div>
  )
}

export const MobileSider = () => {
  const open = useMobileSider((state) => state.open)
  if (!open) {
    return null
  }
  return (
    <>
      <div className={styles.drawerMask} onClick={closeMobileSider} />
      <div className={styles.drawer}>
        <Sider mobile />
      </div>
    </>
  )
}