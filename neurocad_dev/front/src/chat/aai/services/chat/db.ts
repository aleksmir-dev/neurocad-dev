// app/core/chat/front/aai/services/chat/db.ts
//
// История диалогов — в базе платформы (таблица nc_chats через модуль /chat);
// IndexedDB держит только файлы-вложения. Путь вынесен в одну константу:
// панель живёт под /chat, страница модуля — тоже, так что адрес единый.

import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { type Session, type SessionSummary } from './types.js'

const DB_VERSION = 11

//: API истории чата (модуль app/core/chat). Переопределяется через window для встраивания.
export const CHAT_API: string =
  (globalThis as { __neurocadChatApi__?: string }).__neurocadChatApi__ ?? '/api/chat'

export type StoredFile = {
  id: string
  blob: Blob
}

type StoredSessionSummary = SessionSummary & { fileIds: string[] }

interface ChatDB extends DBSchema {
  // We keep these stores so the IndexedDB schema doesn't break, 
  // but we no longer write sessions to them (we use the backend now).
  sessions: { key: string; value: Session }
  sessionSummaries: {
    key: string
    value: StoredSessionSummary
    indexes: { fileIds: string }
  }
  files: { key: string; value: StoredFile }
  sessionsStaging: { key: string; value: Session }
  filesStaging: { key: string; value: StoredFile }
}

let dbPromise: Promise<IDBPDatabase<ChatDB>> | null = null

const getDB = () =>
  (dbPromise ??= openDB<ChatDB>('chat-demo', DB_VERSION, {
    upgrade(db, _oldVersion, _newVersion, tx) {
      for (const name of ['sessions', 'files', 'sessionsStaging', 'filesStaging'] as const) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' })
        }
      }
      const summaries = db.objectStoreNames.contains('sessionSummaries')
        ? tx.objectStore('sessionSummaries')
        : db.createObjectStore('sessionSummaries', { keyPath: 'id' })
      if (!summaries.indexNames.contains('fileIds')) {
        summaries.createIndex('fileIds', 'fileIds', { multiEntry: true })
      }
    },
  }).catch((error: unknown) => {
    dbPromise = null
    throw error
  }))

export const reportStorageError = (action: string) => (error: unknown) => {
  console.error(`[storage] ${action} failed`, error)
}

// --- SESSIONS (Talking to backend) ---

/** Гость: не вошёл в аккаунт (флаг из ChatDockWidget) или билет публичной
 *  страницы (учётки нет) — историю чата храним в localStorage. */
const isGuest = (): boolean => {
  if ((globalThis as { __neurocadChatGuest__?: boolean }).__neurocadChatGuest__ === true) return true
  try {
    const saved = sessionStorage.getItem('neurocad:site-ticket')
    return Boolean(saved && Number(saved.split('.')[0]) * 1000 > Date.now())
  } catch {
    return false
  }
}

const withTicket = (init: RequestInit = {}): RequestInit => {
  const ticket = sessionStorage.getItem('neurocad:site-ticket')
  if (!ticket) return init
  const headers = new Headers(init.headers)
  headers.set('x-site-ticket', ticket)
  return { ...init, headers }
}

// --- история гостя: localStorage (сервер её не сохраняет) ---

const GUEST_KEY = 'neurocad:guest-chats'

type GuestStore = {
  summaries: SessionSummary[]
  sessions: Record<string, Session>
}

const readGuest = (): GuestStore => {
  try {
    const raw = localStorage.getItem(GUEST_KEY)
    if (!raw) return { summaries: [], sessions: {} }
    const parsed = JSON.parse(raw) as Partial<GuestStore>
    return {
      summaries: Array.isArray(parsed.summaries) ? parsed.summaries : [],
      sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
    }
  } catch {
    return { summaries: [], sessions: {} }
  }
}

const writeGuest = (data: GuestStore): void => {
  try {
    localStorage.setItem(GUEST_KEY, JSON.stringify(data))
  } catch {
    /* переполнение/приватный режим — молча */
  }
}

const guestSummary = (s: Session): SessionSummary => ({
  id: s.id,
  title: s.title,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
})

export const loadSessionSummaries = async (): Promise<SessionSummary[]> => {
  if (isGuest()) {
    return [...readGuest().summaries].sort((a, b) => b.updatedAt - a.updatedAt)
  }
  const res = await fetch(`${CHAT_API}/chats`, withTicket())
  if (!res.ok) throw new Error('Failed to load chats')
  return await res.json()
}

/** Удалённые (мягко) чаты — для восстановления из списка удалённых. */
export const loadDeletedSessionSummaries = async (): Promise<SessionSummary[]> => {
  if (isGuest()) return []
  const res = await fetch(`${CHAT_API}/chats?deleted=1`, withTicket())
  if (!res.ok) throw new Error('Failed to load deleted chats')
  return await res.json()
}

/** Восстановить удалённый чат (is_deleted → false). */
export const restoreSession = async (sessionId: string): Promise<void> => {
  if (isGuest()) return
  const res = await fetch(`${CHAT_API}/chats/${sessionId}/restore`, withTicket({ method: 'POST' }))
  if (!res.ok) throw new Error('Failed to restore chat')
}

export const loadSession = async (id: string): Promise<Session | undefined> => {
  if (isGuest()) return readGuest().sessions[id]
  const res = await fetch(`${CHAT_API}/chats/${id}`, withTicket())
  if (!res.ok) return undefined
  return await res.json()
}

export const saveSession = async (session: Session, files: StoredFile[] = []): Promise<void> => {
  // Save files to local IndexedDB
  if (files.length > 0) {
    const tx = (await getDB()).transaction('files', 'readwrite')
    await Promise.all([...files.map((file) => tx.store.put(file)), tx.done])
  }

  // Гость: история живёт в localStorage (на сервере его чатов нет).
  if (isGuest()) {
    const data = readGuest()
    data.sessions[session.id] = session
    data.summaries = [...data.summaries.filter((x) => x.id !== session.id), guestSummary(session)]
    writeGuest(data)
    return
  }

  // Save session to backend
  const res = await fetch(`${CHAT_API}/chats`, withTicket({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(session)
  }))
  if (!res.ok) throw new Error('Failed to save chat')
}

export const renameSession = async (id: string, title: string): Promise<void> => {
  const session = await loadSession(id)
  if (session) {
    session.title = title
    await saveSession(session)
  }
}

export const deleteSession = async (sessionId: string): Promise<void> => {
  if (isGuest()) {
    const data = readGuest()
    data.summaries = data.summaries.filter((x) => x.id !== sessionId)
    delete data.sessions[sessionId]
    writeGuest(data)
    return
  }
  const res = await fetch(`${CHAT_API}/chats/${sessionId}`, withTicket({ method: 'DELETE' }))
  if (!res.ok) throw new Error('Failed to delete chat')
}

// --- FILES (Still local, original logic) ---

const putFiles = async (store: 'files' | 'filesStaging', files: StoredFile[]) => {
  const tx = (await getDB()).transaction(store, 'readwrite')
  await Promise.all([...files.map((file) => tx.store.put(file)), tx.done])
}

export const saveFiles = (files: StoredFile[]): Promise<void> => putFiles('files', files)

export const loadFile = async (id: string): Promise<Blob | undefined> =>
  (await (await getDB()).get('files', id))?.blob

// --- STAGING (Original logic for import/export stubs) ---

export const clearStaging = async (): Promise<void> => {
  const tx = (await getDB()).transaction(['sessionsStaging', 'filesStaging'], 'readwrite')
  await Promise.all([
    tx.objectStore('sessionsStaging').clear(),
    tx.objectStore('filesStaging').clear(),
    tx.done,
  ])
}

export const addStagingSession = async (session: Session): Promise<void> => {
  await (await getDB()).add('sessionsStaging', session)
}

export const saveStagingFiles = (files: StoredFile[]): Promise<void> =>
  putFiles('filesStaging', files)

export const updateStagingFileTypes = async (types: ReadonlyMap<string, string>): Promise<void> => {
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  await Promise.all([
    (async () => {
      for (let cursor = await tx.store.openCursor(); cursor; cursor = await cursor.continue()) {
        const session = cursor.value
        let changed = false
        for (const message of session.messages) {
          if (message.role !== 'user') continue
          for (const file of message.files) {
            const type = types.get(file.id) ?? ''
            if (file.mimeType !== type) {
              file.mimeType = type
              changed = true
            }
          }
        }
        if (changed) await cursor.update(session)
      }
    })(),
    tx.done,
  ])
}

export const commitStaging = async (): Promise<SessionSummary[]> => {
  // Stub: we don't use local staging for sessions anymore since they are on the server
  return []
}