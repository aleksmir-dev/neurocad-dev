// app/core/chat/front/aai/services/chat/store.ts

// Системная подсказка приходит с сервера (модуль /chat → /chat/config):
// панель не задаёт её сама, чтобы «кто ты» определял владелец проекта.
const serverSystemPrompt = (): string | undefined => {
  const value = (globalThis as { __neurocadChatSystemPrompt__?: string }).__neurocadChatSystemPrompt__
  return value && value.trim() ? value : undefined
}

import { create } from 'zustand'
import { createId } from '../../utils/id.js'
import { ApiError, streamMessage } from '../api/client.js'
import type { ChatModel, CreateMessageRequest } from '../api/types.js'
import { extractFileIds, getFileErrorCode, isRetryableApiError } from '../api/errors.js'
import { cancelUpload, describeUploadError, uploadAttachment, useUploads } from '../attachments.js'
import { useSettings } from '../settings.js'
import { appendBranch, getVisibleMessages, normalizeSession, selectVersion } from './branches.js'
import * as db from './db.js'
import {
  clearAllDrafts,
  clearDraft,
  clearSentDraft,
  getDraft,
  prepareDraftMessage,
} from './drafts.js'
import { createLatestReminder } from './latestReminder.js'
import { catalogPrompt, catalogTools, htmlPagePrompt, htmlPageTools, htmlTemplatePrompt, htmlTemplateTools, runHtmlTool } from './htmlTools.js'
import { activeModuleAgent } from '../../../../lib/moduleAgent.js'
import {
  applyEvent,
  canContinueReply,
  getContextRounds,
  settleReply,
  toRequestMessages,
} from './reply.js'
import {
  toSessionSummary,
  type AssistantMessage,
  type FileAttachment,
  type Message,
  type Session,
  type SessionSummary,
  type UserMessage,
} from './types.js'

/** deepseek-flash supports both deep thinking and image input */
const MODEL: ChatModel = 'deepseek-flash'
/** System prompt that all generation requests carry */
const SYSTEM_PROMPT = '该助手为DeepSeek，由深度求索公司创造。'
/** Keep recently opened details; current session, streaming, and unsaved sessions are not evicted. */
const SESSION_CACHE_LIMIT = 5
/** Safety review is always on; all requests use extended mode */
const SAFETY_CHECK = { level: 'high' } as const
/** Maximum number of re-uploads and resends after server marks file_id as invalid (not including first request) */
const FILE_RETRY_LIMIT = 2
/** Backoff base, nth retry waits 2^n times; give up after consecutive failures reach limit and show original error */
const FILE_RETRY_BASE_DELAY = 1000

/** Reading links is always on; smart search toggle controls whether search tool (including deep search) is additionally declared. */
const serverTools = (search: boolean): CreateMessageRequest['tools'] => {
  const tools: CreateMessageRequest['tools'] = [
    { type: 'deepseek_read_url', name: 'deepseek_read_url' },
  ]
  if (search) {
    tools.push({ type: 'deepseek_web_search', name: 'deepseek_web_search' })
  }
  return tools
}

/** Requests allowed to auto-generate title; after manual rename, cancel this round's title write, including actively clearing title. */
const titleRequests = new Set<AbortController>()

type ChatState = {
  ready: boolean
  initError: boolean
  /** Lock interaction during history import or full delete; original records shown until commit succeeds. */
  importingHistory: boolean
  /** List metadata only, sorted descending by updatedAt; streaming message updates do not change this array. */
  sessions: SessionSummary[]
  /** Удалённые (мягко) чаты: доступны для восстановления из списка удалённых. */
  deletedSessions: SessionSummary[]
  sessionCache: Record<string, Session>
  sessionLoadErrors: Record<string, boolean>
  sessionSaveErrors: Record<string, boolean>
  /** null means new conversation (welcome page) */
  activeId: string | null
  /** Sessions currently generating replies */
  streaming: Record<string, AbortController>
  /** Явно нажат «Новый чат»: док не должен автоматически открывать последний сохранённый */
  freshChat: boolean
  /** id будущей сессии для нового чата (проект заранее создал карточку с этим id) */
  pendingChatId: string | null
}

export const useChatStore = create<ChatState>(() => ({
  ready: false,
  initError: false,
  importingHistory: false,
  sessions: [],
  deletedSessions: [],
  sessionCache: {},
  sessionLoadErrors: {},
  sessionSaveErrors: {},
  activeId: null,
  streaming: {},
  freshChat: false,
  pendingChatId: null,
}))

const { getState: get, setState: set } = useChatStore

const sortSessions = (sessions: SessionSummary[]) =>
  [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)

const getSession = (id: string) => {
  const cache = get().sessionCache
  return Object.hasOwn(cache, id) ? cache[id] : undefined
}

const getStreamController = (id: string) => {
  const streams = get().streaming
  return Object.hasOwn(streams, id) ? streams[id] : undefined
}

const sameSummary = (a: SessionSummary, b: SessionSummary) =>
  a.title === b.title && a.createdAt === b.createdAt && a.updatedAt === b.updatedAt

const sessionAccess = new Map<string, number>()
const unsavedSessions = new Set<string>()
/** Keep original files on save failure; release after retry succeeds. */
const pendingFiles = new Map<string, db.StoredFile[]>()
const deletingSessions = new Set<string>()
const deletionTasks = new Set<Promise<boolean>>()
const streamFlushes = new Map<string, () => void>()
let accessSequence = 0
let historyEpoch = 0
let initTask: Promise<void> | undefined
const sessionLoads = new Map<string, { promise: Promise<void> }>()

const touchSession = (id: string) => sessionAccess.set(id, ++accessSequence)

const trimSessionCache = () => {
  const state = get()
  const ids = Object.keys(state.sessionCache)
  if (ids.length <= SESSION_CACHE_LIMIT) {
    return
  }
  const removable = ids
    .filter(
      (id) =>
        id !== state.activeId &&
        !Object.hasOwn(state.streaming, id) &&
        !unsavedSessions.has(id) &&
        !deletingSessions.has(id)
    )
    .sort((a, b) => (sessionAccess.get(a) ?? 0) - (sessionAccess.get(b) ?? 0))
  const evicted = new Set(removable.slice(0, ids.length - SESSION_CACHE_LIMIT))
  for (const id of evicted) {
    sessionAccess.delete(id)
  }
  if (evicted.size > 0) {
    set({
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([id]) => !evicted.has(id))
      ),
    })
  }
}

const updateSession = (id: string, update: (session: Session) => Session) =>
  set((state) => {
    const previous = Object.hasOwn(state.sessionCache, id) ? state.sessionCache[id] : undefined
    if (!previous) {
      return state
    }
    const session = update(previous)
    if (session === previous) {
      return state
    }
    return {
      sessionCache: { ...state.sessionCache, [id]: session },
      sessions: sameSummary(previous, session)
        ? state.sessions
        : sortSessions(
            state.sessions.map((summary) =>
              summary.id === id ? toSessionSummary(session) : summary
            )
          ),
    }
  })

const updateReply = (sessionId: string, reply: AssistantMessage) =>
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.id === reply.id
        ? { ...reply, parentId: message.parentId, selectedChildId: message.selectedChildId }
        : message
    ),
  }))

const persist = (sessionId: string) => {
  const session = getSession(sessionId)
  if (session) {
    unsavedSessions.add(sessionId)
    if (deletingSessions.has(sessionId)) {
      return
    }
    const epoch = historyEpoch
    const files = pendingFiles.get(sessionId)
    void db
      .saveSession(session, files)
      .then(() => {
        if (epoch !== historyEpoch || !getSession(sessionId)) {
          return
        }
        if (pendingFiles.get(sessionId) === files) {
          pendingFiles.delete(sessionId)
        }
        if (getSession(sessionId) === session) {
          unsavedSessions.delete(sessionId)
          set((state) => ({
            sessionSaveErrors: Object.fromEntries(
              Object.entries(state.sessionSaveErrors).filter(([id]) => id !== sessionId)
            ),
          }))
          trimSessionCache()
        }
      })
      .catch((error: unknown) => {
        db.reportStorageError('save session')(error)
        if (epoch === historyEpoch && getSession(sessionId)) {
          set((state) => ({
            sessionSaveErrors: { ...state.sessionSaveErrors, [sessionId]: true },
          }))
        }
      })
  }
}

export const retrySaveSessions = () => {
  if (!get().importingHistory) {
    unsavedSessions.forEach(persist)
  }
}

/** Flush unrendered increments before leaving; browser may pause animation frames while hidden. */
export const bindChatPersistence = () => {
  const save = () => {
    if (get().importingHistory) {
      return
    }
    for (const [id, flush] of streamFlushes) {
      flush()
      persist(id)
    }
    for (const id of unsavedSessions) {
      if (!streamFlushes.has(id)) {
        persist(id)
      }
    }
  }
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      save()
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', save)
  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', save)
  }
}

/** Create reply with current toggles: deep thinking maps to thinking, smart search controls deepseek_web_search. */
const createReply = (): AssistantMessage => {
  const { thinking, search } = useSettings.getState()
  return {
    id: createId(),
    role: 'assistant',
    createdAt: Date.now(),
    model: MODEL,
    thinking,
    search,
    prefix: true,
    status: 'pending',
    blocks: [],
  }
}

/** Replies still generating (not finished when page closed or exported) are treated as "stopped" */
const settleInterrupted = (session: Session): Session => {
  if (
    !session.messages.some(
      (m) => m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming')
    )
  ) {
    return session
  }
  return {
    ...session,
    messages: session.messages.map((m) =>
      m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming')
        ? settleReply(m, 'stopped', session.updatedAt)
        : m
    ),
  }
}

export const initChat = (): Promise<void> => {
  if (get().ready) {
    return Promise.resolve()
  }
  if (initTask) {
    return initTask
  }
  const epoch = historyEpoch
  set({ initError: false })
  initTask = (async () => {
    try {
      const summaries = await db.loadSessionSummaries()
      if (epoch === historyEpoch) {
        set({ ready: true, sessions: sortSessions(summaries) })
      }
    } catch (error) {
      if (epoch === historyEpoch) {
        set({ initError: true })
        db.reportStorageError('read local sessions')(error)
      }
    } finally {
      if (epoch === historyEpoch) {
        initTask = undefined
      }
    }
  })()
  return initTask
}

/** Merge concurrent reads of same session; switching only changes activeId, old requests won't switch UI back. */
const ensureSessionLoaded = (id: string): Promise<void> => {
  if (getSession(id)) {
    return Promise.resolve()
  }
  const pending = sessionLoads.get(id)
  if (pending) {
    return pending.promise
  }
  const epoch = historyEpoch
  set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: false } }))
  const load = { promise: Promise.resolve() }
  sessionLoads.set(id, load)
  load.promise = (async () => {
    try {
      const stored = await db.loadSession(id)
      if (epoch !== historyEpoch || sessionLoads.get(id) !== load) {
        return
      }
      const summary = get().sessions.find((session) => session.id === id)
      if (!summary) {
        return
      }
      if (!stored) {
        throw new Error(`Session ${id} is missing from local storage`)
      }
      const settled = settleInterrupted(normalizeSession(stored))
      // Rename may have occurred while reading; keep latest metadata and don't overwrite with old read.
      const session = sameSummary(settled, summary) ? settled : { ...settled, ...summary }
      touchSession(id)
      set((state) => ({ sessionCache: { ...state.sessionCache, [id]: session } }))
      if (session !== stored) {
        persist(id)
      }
      trimSessionCache()
    } catch (error) {
      if (epoch === historyEpoch && sessionLoads.get(id) === load) {
        set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: true } }))
        db.reportStorageError('read session')(error)
      }
    } finally {
      if (sessionLoads.get(id) === load) {
        sessionLoads.delete(id)
      }
    }
  })()
  return load.promise
}

/** Wait for all replies to finish (persist) */
const waitForIdle = (sessionId?: string) =>
  new Promise<void>((resolve) => {
    const isIdle = (state: ChatState) =>
      sessionId === undefined
        ? Object.keys(state.streaming).length === 0
        : !Object.hasOwn(state.streaming, sessionId)
    if (isIdle(get())) {
      resolve()
      return
    }
    const unsubscribe = useChatStore.subscribe((state) => {
      if (isIdle(state)) {
        unsubscribe()
        resolve()
      }
    })
  })

/**
 * Replace conversation history: write to staging first, then atomically replace old records on success; writing empty deletes all sessions and attachments.
 * Stops generation and prevents session modification during replacement; on failure, clears staging and keeps original records.
 */
export const replaceHistory = async (write: () => Promise<void>): Promise<number> => {
  if (get().importingHistory) {
    throw new Error('History replacement is already in progress')
  }
  set({ importingHistory: true })
  try {
    for (const controller of Object.values(get().streaming)) {
      controller.abort()
    }
    // Synchronize already-started single deletions to memory first, so if this replacement fails, list doesn't show deleted records.
    await Promise.all(deletionTasks)
    historyEpoch += 1
    initTask = undefined
    sessionLoads.clear()
    await waitForIdle()
    await db.clearStaging()
    let summaries: SessionSummary[]
    try {
      await write()
      summaries = await db.commitStaging()
    } catch (error) {
      await db.clearStaging().catch(db.reportStorageError('clear unfinished history replacement'))
      throw error
    }
    sessionAccess.clear()
    unsavedSessions.clear()
    pendingFiles.clear()
    clearAllDrafts()
    set({
      ready: true,
      initError: false,
      sessions: sortSessions(summaries),
      sessionCache: {},
      sessionLoadErrors: {},
      sessionSaveErrors: {},
      activeId: null,
    })
    return summaries.length
  } finally {
    set({ importingHistory: false })
    retrySaveSessions()
    const { activeId, ready } = get()
    // On replacement failure, restore cancelled detail reads, original records continue to work.
    if (activeId !== null) {
      void ensureSessionLoaded(activeId)
    } else if (!ready) {
      void initChat()
    }
  }
}

/**
 * Сбросить стор при смене пользователя (вход/выход): у каждого пользователя
 * своя история чатов, а стор живёт в памяти вкладки — без сброса новый
 * пользователь видел бы сессии и активный диалог предыдущего.
 */
export const resetChat = (): void => {
  for (const controller of Object.values(get().streaming)) {
    try {
      controller.abort()
    } catch {
      /* ignore */
    }
  }
  for (const controller of titleRequests) {
    try {
      controller.abort()
    } catch {
      /* ignore */
    }
  }
  titleRequests.clear()
  sessionAccess.clear()
  unsavedSessions.clear()
  pendingFiles.clear()
  deletingSessions.clear()
  deletionTasks.clear()
  streamFlushes.clear()
  sessionLoads.clear()
  historyEpoch += 1
  initTask = undefined
  set({
    ready: false,
    initError: false,
    importingHistory: false,
    sessions: [],
    deletedSessions: [],
    sessionCache: {},
    sessionLoadErrors: {},
    sessionSaveErrors: {},
    activeId: null,
    freshChat: false,
    pendingChatId: null,
    streaming: {},
  })
}

export const newChat = (sessionId?: string) => {
  if (!get().importingHistory) {
    // sessionId — заранее известный id нового чата (проект уже создал карточку)
    set({ activeId: null, freshChat: true, pendingChatId: sessionId ?? null })
    trimSessionCache()
  }
}

export const selectSession = (id: string) => {
  if (!get().importingHistory && get().sessions.some((session) => session.id === id)) {
    touchSession(id)
    set({ activeId: id, freshChat: false, pendingChatId: null })
    void ensureSessionLoaded(id)
    trimSessionCache()
  }
}

export const renameSession = (id: string, title: string) => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return
  }
  const controller = getStreamController(id)
  if (controller) {
    titleRequests.delete(controller)
  }
  if (getSession(id)) {
    updateSession(id, (session) => ({ ...session, title }))
    persist(id)
  } else {
    set((state) => ({
      sessions: state.sessions.map((session) =>
        session.id === id ? { ...session, title } : session
      ),
    }))
    void db.renameSession(id, title).catch(db.reportStorageError('rename session'))
  }
}

/**
 * Delete session; local original files only cleaned when no other session references them. Remote files not deleted: import, edit, regenerate reuse same attachment;
 * same server file may be referenced by multiple sessions, no reference counting maintained.
 */
export const removeSession = (id: string): Promise<boolean> => {
  const task = removeSessionData(id).finally(() => deletionTasks.delete(task))
  deletionTasks.add(task)
  return task
}

const removeSessionData = async (id: string): Promise<boolean> => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return false
  }
  const epoch = historyEpoch
  deletingSessions.add(id)
  try {
    getStreamController(id)?.abort()
    // Wait for this session's stream to finish, avoid being written back after deletion.
    await waitForIdle(id)
    if (epoch !== historyEpoch) {
      return false
    }
    await db.deleteSession(id)
    if (epoch !== historyEpoch) {
      return true
    }
    sessionLoads.delete(id)
    sessionAccess.delete(id)
    unsavedSessions.delete(id)
    pendingFiles.delete(id)
    clearDraft(id)
    set((state) => ({
      sessions: state.sessions.filter((session) => session.id !== id),
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([key]) => key !== id)
      ),
      sessionLoadErrors: Object.fromEntries(
        Object.entries(state.sessionLoadErrors).filter(([key]) => key !== id)
      ),
      sessionSaveErrors: Object.fromEntries(
        Object.entries(state.sessionSaveErrors).filter(([key]) => key !== id)
      ),
      activeId: state.activeId === id ? null : state.activeId,
    }))
    return true
  } catch (error) {
    db.reportStorageError('delete session')(error)
    return false
  } finally {
    deletingSessions.delete(id)
    // On delete failure, keep session and save latest state after stopping generation.
    if (getSession(id)) {
      if (get().importingHistory) {
        unsavedSessions.add(id)
      } else {
        persist(id)
      }
    }
  }
}

export const stopReply = (sessionId: string) => getStreamController(sessionId)?.abort()

/** Загрузить список удалённых (мягко) чатов — для диалога восстановления. */
export const loadDeletedSessions = async (): Promise<void> => {
  if (get().importingHistory) return
  try {
    const summaries = await db.loadDeletedSessionSummaries()
    set({ deletedSessions: sortSessions(summaries) })
  } catch (error) {
    db.reportStorageError('load deleted sessions')(error)
  }
}

/** Восстановить удалённый чат: снова в списке живых, выбрать активным. */
export const restoreDeletedSession = async (id: string): Promise<boolean> => {
  if (get().importingHistory) return false
  try {
    await db.restoreSession(id)
  } catch (error) {
    db.reportStorageError('restore session')(error)
    return false
  }
  const restored = get().deletedSessions.find((x) => x.id === id) ?? null
  set((state) => ({
    deletedSessions: state.deletedSessions.filter((x) => x.id !== id),
    sessions: restored && !state.sessions.some((x) => x.id === id)
      ? sortSessions([...state.sessions, restored])
      : state.sessions,
    activeId: id,
  }))
  void ensureSessionLoaded(id)
  return true
}

/**
 * Submit latest draft for specified session; null means new session.
 * Only clear draft after synchronous receipt succeeds, attachment originals taken over by session; save failure still retry via save entry.
 */
export const sendMessage = (targetSessionId: string | null) => {
  if (get().importingHistory || !get().ready) {
    return false
  }
  const prepared = prepareDraftMessage(getDraft(targetSessionId), useUploads.getState().tasks)
  if (!prepared) {
    return false
  }
  const { text, files } = prepared
  const now = Date.now()
  let sessionId = targetSessionId
  if (
    sessionId !== null &&
    (deletingSessions.has(sessionId) || getStreamController(sessionId) || !getSession(sessionId))
  ) {
    return false
  }
  if (sessionId === null) {
    const pendingId = get().pendingChatId
    const session: Session = {
      id: pendingId ?? createId(),
      title: '',
      createdAt: now,
      updatedAt: now,
      messages: [],
      rootMessageId: null,
    }
    sessionId = session.id
    touchSession(session.id)
    set((state) => ({
      sessions: [toSessionSummary(session), ...state.sessions],
      sessionCache: { ...state.sessionCache, [session.id]: session },
      activeId: session.id,
      pendingChatId: null,
    }))
  }
  const current = getSession(sessionId)
  if (!current) {
    return false
  }
  const history = getVisibleMessages(current)
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: text,
    files: files.map(({ id, serverId, name, size, isImage, mimeType }) => ({
      id,
      serverId,
      name,
      size,
      isImage,
      mimeType,
    })),
    createdAt: now,
  }
  const reply = createReply()
  updateSession(sessionId, (session) => ({
    ...appendBranch(session, history.at(-1)?.id ?? null, [question, reply]),
    updatedAt: now,
  }))
  if (files.length > 0) {
    pendingFiles.set(sessionId, [
      ...(pendingFiles.get(sessionId) ?? []),
      ...files.map(({ id, blob }) => ({ id, blob })),
    ])
  }
  persist(sessionId)
  clearSentDraft(targetSessionId)
  void streamReply(sessionId, reply, { history, question })
  // Первое сообщение в чате экземпляра (посадочная и т.п.): открываем модуль
  // этого экземпляра (openModulePath, напр. /assistent) — полноэкранный чат
  // покажет уже отправленное сообщение и ответ модели (та же сессия в сторе).
  const instanceAgent = activeModuleAgent()
  if (instanceAgent?.openModulePath && history.length === 0) {
    openAppRoute(instanceAgent.openModulePath)
  }
  return true
}

/** Перейти на SPA-маршрут без перезагрузки (из стора, вне react-router). */
function openAppRoute(path: string): void {
  try {
    if (window.location.pathname === path) return
    window.history.pushState({}, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  } catch {
    window.location.assign(path)
  }
}

/** Regenerate reply on current path: add version under original question, don't overwrite old reply and subsequent conversation. */
export const regenerateReply = (sessionId: string, messageId?: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index =
    messageId === undefined ? path.length - 1 : path.findIndex((m) => m.id === messageId)
  const question = path[index - 1]
  if (question?.role !== 'user' || path[index]?.role !== 'assistant') {
    return
  }
  const history = path.slice(0, index - 1)
  const reply = createReply()
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, question.id, [reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  void streamReply(sessionId, reply, { history, question })
}

/** After editing question, add new version under same parent, keep original files; old question's replies and subsequent conversation can still be switched back. */
export const editMessage = (sessionId: string, messageId: string, content: string): boolean => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return false
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return false
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((message) => message.id === messageId)
  const previous = path[index]
  const text = content.trim()
  if (previous?.role !== 'user' || (!text && previous.files.length === 0)) {
    return false
  }
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: text,
    files: previous.files,
    createdAt: Date.now(),
  }
  const reply = createReply()
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, path[index - 1]?.id ?? null, [question, reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  void streamReply(sessionId, reply, { history: path.slice(0, index), question })
  return true
}

export const selectMessageVersion = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  if (getStreamController(sessionId)) {
    return
  }
  updateSession(sessionId, (session) => selectVersion(session, messageId))
  persist(sessionId)
}

/** Continue last incomplete reply: keep original message and toggles, only append new stream content after original blocks. */
export const continueReply = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const question = path.at(-2)
  const previous = path.at(-1)
  if (
    question?.role !== 'user' ||
    previous?.role !== 'assistant' ||
    previous.id !== messageId ||
    !canContinueReply(previous)
  ) {
    return
  }
  const { thinking, search } = useSettings.getState()
  const reply: AssistantMessage = {
    ...previous,
    // For replies without recorded request config, use default model and current toggles when continuing.
    model: previous.model ?? MODEL,
    thinking: previous.thinking ?? thinking,
    search: previous.search ?? search,
    status: 'pending',
    stopReason: undefined,
    stopDetails: undefined,
    error: undefined,
  }
  updateReply(sessionId, reply)
  updateSession(sessionId, (s) => ({ ...s, updatedAt: Date.now() }))
  persist(sessionId)
  void streamReply(sessionId, reply, { history: path.slice(0, -2), question, prefix: previous })
}

/** Retry after attachment upload failure: keep original reply position, re-upload and request again */
export const retryUpload = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((message) => message.id === messageId)
  const question = path[index - 1]
  const previous = path[index]
  if (
    question?.role !== 'user' ||
    previous?.role !== 'assistant' ||
    previous.error?.kind !== 'upload'
  ) {
    return
  }
  const reply: AssistantMessage = { ...previous, status: 'pending', error: undefined }
  updateReply(sessionId, reply)
  persist(sessionId)
  void streamReply(sessionId, reply, { history: path.slice(0, index - 1), question })
}

type Request = { history: Message[]; question: UserMessage; prefix?: AssistantMessage }

/** Write serverId from re-upload back to all messages in session referencing same attachment (edit, regenerate share attachments) */
const saveServerIds = (sessionId: string, serverIds: Map<string, string>) => {
  if (serverIds.size === 0) {
    return
  }
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.role === 'user' && message.files.some((file) => serverIds.has(file.id))
        ? {
            ...message,
            files: message.files.map((file) =>
              serverIds.has(file.id) ? { ...file, serverId: serverIds.get(file.id) ?? null } : file
            ),
          }
        : message
    ),
  }))
  persist(sessionId)
}

/**
 * Server-side ID of attachment: use existing directly; wait for same task if uploading; otherwise read local original and re-upload.
 * If no local original either (imported document attachment only has metadata), return null, attachment is display-only and not included in request.
 */
const ensureServerId = async (apiKey: string, file: FileAttachment): Promise<string | null> => {
  if (file.serverId) {
    return file.serverId
  }
  const task = useUploads.getState().tasks[file.id]
  if (task?.status === 'done') {
    return task.serverId
  }
  const blob = await db.loadFile(file.id)
  if (!blob) {
    return null
  }
  return uploadAttachment(apiKey, file.id, blob, file.name, file.isImage)
}

/** Replace request snapshot with latest messages in session: serverId reset before re-upload, snapshot must update accordingly */
const refreshRequest = (sessionId: string, request: Request): Request => {
  const session = getSession(sessionId)
  if (!session) {
    return request
  }
  const byId = new Map(session.messages.map((message) => [message.id, message]))
  const pick = <T extends Message>(message: T): T =>
    (byId.get(message.id) as T | undefined) ?? message
  return {
    history: request.history.map(pick),
    question: pick(request.question),
    prefix: request.prefix,
  }
}

/**
 * Complete serverId for attachments before sending.
 * - Attachments in current question filled in parallel; any failure causes overall failure, successful ones saved back and reused on retry;
 * - Attachments in historical rounds (only entering context) without serverId, mostly imported images: filled back from most recent message, silently skip failures, attachment not included in this request, retried next send.
 */
const prepareFiles = async (sessionId: string, request: Request, signal: AbortSignal) => {
  const epoch = historyEpoch
  // When server marks file_id invalid, serverId in session is cleared; replace request snapshot with latest messages first,
  // otherwise snapshot still has old id and re-upload reuses it directly.
  request = refreshRequest(sessionId, request)
  const apiKey = useSettings.getState().apiKey ?? ''
  const serverIds = new Map<string, string>()
  // Stop generation immediately; upload itself not cancelled (input and other messages may share same task), serverId saved back after completion
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
  const uploads = Promise.allSettled(
    request.question.files.map(async (file) => {
      const serverId = await ensureServerId(apiKey, file)
      if (serverId) {
        serverIds.set(file.id, serverId)
      }
    })
  )
  void uploads.then(() => {
    if (epoch === historyEpoch) {
      saveServerIds(sessionId, serverIds)
    }
  })
  const results = await Promise.race([uploads, aborted])
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) {
    throw failed.reason
  }

  const pending = new Map<string, FileAttachment>()
  for (const [user] of getContextRounds(request.history).toReversed()) {
    for (const file of user.files) {
      if (!file.serverId && !serverIds.has(file.id) && !pending.has(file.id)) {
        pending.set(file.id, file)
      }
    }
  }
  for (const file of pending.values()) {
    signal.throwIfAborted()
    try {
      const serverId = await Promise.race([ensureServerId(apiKey, file), aborted])
      if (serverId) {
        serverIds.set(file.id, serverId)
        saveServerIds(sessionId, new Map([[file.id, serverId]]))
      }
    } catch {
      signal.throwIfAborted()
    }
  }

  // Re-fetch history and question from session with completed serverIds, ensure request has all serverIds
  const session = getSession(sessionId)
  const resolve = <T extends Message>(message: T): T =>
    (session?.messages.find((m) => m.id === message.id) as T | undefined) ?? message
  return {
    history: request.history.map(resolve),
    question: resolve(request.question),
    prefix: request.prefix,
  }
}

/** Server file_ids actually used in this request */
const collectServerFileIds = (request: Request): Set<string> => {
  const ids = new Set<string>()
  const add = (files: FileAttachment[]) => {
    for (const file of files) {
      if (file.serverId) {
        ids.add(file.serverId)
      }
    }
  }
  add(request.question.files)
  for (const [user] of getContextRounds(request.history)) {
    add(user.files)
  }
  return ids
}

/**
 * When server marks file_id invalid, clear corresponding attachment's serverId and discard old upload task,
 * next fill re-reads local original and uploads. If error names file_id, reset only those;
 * if not named (e.g., invalid file_id), reset all attachments used in this request.
 */
const reuploadInvalidatedFiles = (sessionId: string, request: Request, error: unknown): boolean => {
  if (!(error instanceof ApiError) || !getFileErrorCode(error)) {
    return false
  }
  const mentioned = extractFileIds(error.message)
  // Retry snapshot still has previous cleared serverId, replace with latest messages from session first
  const targets =
    mentioned.length > 0
      ? new Set(mentioned)
      : collectServerFileIds(refreshRequest(sessionId, request))
  const session = getSession(sessionId)
  if (targets.size === 0 || !session) {
    return false
  }
  const localIds: string[] = []
  const messages = session.messages.map((message) => {
    if (message.role !== 'user') {
      return message
    }
    let changed = false
    const files = message.files.map((file) => {
      if (!file.serverId || !targets.has(file.serverId)) {
        return file
      }
      localIds.push(file.id)
      changed = true
      return { ...file, serverId: null }
    })
    return changed ? { ...message, files } : message
  })
  if (localIds.length === 0) {
    return false
  }
  updateSession(sessionId, (current) => ({ ...current, messages }))
  // Upload task may still have same invalid serverId, clear it so ensureServerId re-uploads
  localIds.forEach(cancelUpload)
  persist(sessionId)
  return true
}

/** Backoff wait before re-upload; immediately return on stop generation, caller settles as stopped */
const waitForRetry = (attempt: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    function onAbort() {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(
      () => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      },
      FILE_RETRY_BASE_DELAY * 2 ** attempt
    )
    signal.addEventListener('abort', onAbort, { once: true })
  })

/**
 * Request and consume stream: complete attachment serverIds first, then send request; streaming increments refreshed to memory per animation frame, persisted on complete, fail, or stop.
 * On re-upload failure, reply marked as upload error, retryable.
 * When server marks file_id invalid, re-upload and resend, backoff retry with limit, settle as original error if exceeded.
 */
const streamReply = async (sessionId: string, initial: AssistantMessage, request: Request) => {
  const controller = new AbortController()
  if (!getSession(sessionId)?.title) {
    titleRequests.add(controller)
  }
  set((state) => ({ streaming: { ...state.streaming, [sessionId]: controller } }))
  let reply = initial
  let frame = 0
  const flush = () => {
    cancelAnimationFrame(frame)
    frame = 0
    updateReply(sessionId, reply)
  }
  streamFlushes.set(sessionId, flush)

  let toolRounds = 0
  const extraMessages: Parameters<typeof toRequestMessages> extends never ? never : import('../api/types.js').MessageParam[] = []
  try {
    // Прямой агент модуля (coder → Deep Code, writer → генератор статей):
    // сообщение пользователя уходит агенту как есть, минуя LLM чата.
    const directAgent = activeModuleAgent()
    if (directAgent?.direct && directAgent.run) {
      try {
        // сессия принадлежит этому агенту модуля (не общему чату)
        updateSession(sessionId, (current) => ({ ...current, agent: directAgent.module }))
        // живой прогресс: текст «Думаю…» или таймлайн шагов агента (как в
        // Deep Code) заменяет тело ответа, пока прогон идёт; сам ответ — из run()
        const pushProgress = (progress: import('../../../../lib/moduleAgent.js').ModuleAgentProgress) => {
          if (controller.signal.aborted) return
          if (typeof progress === 'string') {
            reply = { ...reply, status: 'streaming', blocks: [{ type: 'text', text: progress }] }
          } else {
            reply = {
              ...reply,
              status: 'streaming',
              blocks: progress.steps.map((step, index) => ({
                type: 'agent_step' as const,
                key: `agent-${index}`,
                tool: step.tool,
                detail: step.detail,
                status: step.status ?? 'done',
                thinking: step.thinking,
              })),
            }
          }
          updateReply(sessionId, reply)
        }
        pushProgress('⏳ Передаю задачу агенту…')
        persist(sessionId)
        const answer = await directAgent.run(String(request.question.content ?? ''), pushProgress, {
          sessionId,
          // вложения сообщения (картинки/файлы): agent-режим получает только текст,
          // поэтому передаём их, чтобы агент мог их использовать
          files: (request.question.files ?? []).map((f) => ({
            serverId: f.serverId,
            name: f.name,
            isImage: f.isImage,
            mimeType: f.mimeType,
          })),
        })
        reply = settleReply(
          { ...reply, blocks: [{ type: 'text', text: answer || 'Готово.' }] },
          'done',
          Date.now()
        )
      } catch (err) {
        reply = settleReply(
          { ...reply, blocks: [{ type: 'text', text: `Ошибка агента: ${err instanceof Error ? err.message : String(err)}` }] },
          'error',
          Date.now()
        )
      }
      return
    }
    for (let attempt = 0; ; attempt += 1) {
      /** Error before attachment completion is upload failure, request not yet sent */
      let preparing = true
      let receivedContent = false
      try {
        const prepared = await prepareFiles(sessionId, request, controller.signal)
        preparing = false
        // Get current round info after attachments ready; continue uses original reply snapshot, regenerated snapshot saved separately.
        const latestReminder = prepared.prefix
          ? prepared.prefix.latestReminder
          : createLatestReminder(useSettings.getState())
        reply = { ...reply, latestReminder }
        updateReply(sessionId, reply)
        persist(sessionId)
        const messages = toRequestMessages(
          prepared.history,
          prepared.question,
          prepared.prefix,
          initial.thinking ?? false,
          latestReminder
        )
        const messagesForRound = [...messages, ...extraMessages]
        // нет активного агента модуля → это чат техподдержки (Ассистент)
        const supportChat = !activeModuleAgent()
        const events = streamMessage(
          useSettings.getState().apiKey ?? '',
          {
            model: initial.model ?? MODEL,
            system:
              (serverSystemPrompt() ?? SYSTEM_PROMPT) +
              htmlPagePrompt() +
              catalogPrompt() +
              htmlTemplatePrompt() +
              (activeModuleAgent()?.prompt ?? ''),
            messages: messagesForRound,
            // Чат техподдержки (без агента модуля): поиск в интернете и «размышления»
            // запрещены; инструменты (html/catalog/template и т.п.) — только с агентом.
            thinking: {
              type: supportChat ? 'disabled' : initial.thinking ? 'enabled' : 'disabled',
            },
            safety_check: SAFETY_CHECK,
            tools: supportChat
              ? []
              : [
                  ...serverTools(initial.search ?? false),
                  ...htmlPageTools(),
                  ...catalogTools(),
                  ...htmlTemplateTools(),
                  ...(activeModuleAgent()?.tools ?? []),
                ],
            ...(titleRequests.has(controller) ? { title: { enabled: true } } : {}),
          },
          controller.signal
        )
        const blockIndexes = new Map<number, number>()
        // клиентские инструменты (модуль «HTML-страница»): собираем вызовы tool_use.
        // input приходит частями в input_json_delta (индекс блока → текст).
        const clientCalls: { id: string; name: string; input: Record<string, unknown> }[] = []
        const clientByIndex = new Map<number, { call: (typeof clientCalls)[number]; raw: string }>()
        for await (const event of events) {
          receivedContent ||= event.type === 'content_block_start'
          if (
            event.type === 'content_block_start' &&
            event.content_block.type === 'tool_use' &&
            [
              ...['html_page_get', 'html_page_set', 'html_page_append', 'html_template_get', 'html_template_set'],
              'catalog_get_tree', 'catalog_set_tree', 'catalog_from_folder', 'catalog_add_page',
              'catalog_link_page', 'catalog_move', 'catalog_remove', 'catalog_set_default',
              ...(activeModuleAgent()?.tools.map((t) => t.name) ?? []),
            ].includes(event.content_block.name)
          ) {
            const call = {
              id: event.content_block.id,
              name: event.content_block.name,
              input: (event.content_block.input ?? {}) as Record<string, unknown>,
            }
            clientCalls.push(call)
            clientByIndex.set(event.index, { call, raw: '' })
          } else if (event.type === 'content_block_delta' && event.delta.type === 'input_json_delta') {
            const entry = clientByIndex.get(event.index)
            if (entry) entry.raw += event.delta.partial_json
          } else if (event.type === 'content_block_stop') {
            const entry = clientByIndex.get(event.index)
            if (entry && entry.raw.trim()) {
              try {
                entry.call.input = JSON.parse(entry.raw) as Record<string, unknown>
              } catch {
                /* оставляем начальный input */
              }
            }
          }
          if (
            event.type === 'message_delta' &&
            (event.delta.stop_reason === 'end_turn' || event.delta.stop_reason === 'max_tokens') &&
            event.delta.title?.trim() &&
            titleRequests.has(controller) &&
            !controller.signal.aborted &&
            !get().importingHistory
          ) {
            const title = event.delta.title.trim()
            updateSession(sessionId, (session) => (session.title ? session : { ...session, title }))
            titleRequests.delete(controller)
          }
          reply = applyEvent(reply, event, Date.now(), blockIndexes)
          if (document.visibilityState === 'hidden') {
            flush()
          } else {
            frame ||= requestAnimationFrame(flush)
          }
        }
        // Tool-loop для клиентских инструментов: выполнили — отправляем результат модели ещё раз.
        if (clientCalls.length && reply.stopReason === 'tool_use' && toolRounds < 6) {
          toolRounds += 1
          const results = []
          const agent = activeModuleAgent()
          for (const call of clientCalls) {
            if (agent && agent.tools.some((t) => t.name === call.name)) {
              try {
                const out = await agent.runTool(call.name, call.input)
                results.push({
                  type: 'tool_result' as const,
                  tool_use_id: call.id,
                  content: out.content,
                  ...(out.is_error ? { is_error: true } : {}),
                })
              } catch (err) {
                results.push({
                  type: 'tool_result' as const,
                  tool_use_id: call.id,
                  content: JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
                  is_error: true,
                })
              }
              continue
            }
            const res = await runHtmlTool(call.name, { ...call.input, _toolUseId: call.id })
            results.push({
              type: 'tool_result' as const,
              tool_use_id: res.tool_use_id,
              content: res.content,
              ...(res.is_error ? { is_error: true } : {}),
            })
          }
          extraMessages.push(
            { role: 'assistant', content: clientCalls.map((c) => ({ type: 'tool_use' as const, id: c.id, name: c.name, input: c.input })) },
            { role: 'user', content: results },
          )
          // страница/дерево могли измениться — экраны перечитают iframe/дерево
          try {
            window.dispatchEvent(new CustomEvent('neurocad:htmlpage-changed'))
            if (clientCalls.some((c) => c.name.startsWith('catalog_'))) {
              window.dispatchEvent(new CustomEvent('neurocad:catalog-changed'))
            }
          } catch {
            /* ssr/tests */
          }
          continue
        }
        reply = settleReply(reply, 'done', Date.now())
        break
      } catch (error) {
        if (controller.signal.aborted) {
          reply = settleReply(reply, 'stopped', Date.now())
          break
        }
        if (preparing) {
          reply = settleReply(reply, 'error', Date.now(), {
            kind: 'upload',
            message: '',
            localMessage: describeUploadError(error),
            retryable: isRetryableApiError(error),
          })
          break
        }
        // Invalid attachment: re-upload and resend. Don't auto-resend after receiving content blocks (including discarded client tools).
        if (
          attempt < FILE_RETRY_LIMIT &&
          !receivedContent &&
          reuploadInvalidatedFiles(sessionId, request, error)
        ) {
          await waitForRetry(attempt, controller.signal)
          if (controller.signal.aborted) {
            reply = settleReply(reply, 'stopped', Date.now())
            break
          }
          continue
        }
        if (error instanceof ApiError && error.kind === 'interrupted' && reply.stopReason) {
          // Received message_delta stop reason, only missing closing message_stop
          reply = settleReply(reply, 'done', Date.now())
        } else if (error instanceof ApiError) {
          reply = settleReply(reply, 'error', Date.now(), {
            kind: error.kind,
            message: error.message,
            status: error.status,
            localMessage: error.localMessage,
          })
        } else {
          reply = settleReply(reply, 'error', Date.now(), {
            kind: 'protocol',
            message: error instanceof Error ? error.message : String(error),
          })
        }
        break
      }
    }
  } finally {
    titleRequests.delete(controller)
    streamFlushes.delete(sessionId)
    cancelAnimationFrame(frame)
    updateReply(sessionId, reply)
    set((state) => ({
      streaming: Object.fromEntries(
        Object.entries(state.streaming).filter(([id]) => id !== sessionId)
      ),
    }))
    persist(sessionId)
  }
}