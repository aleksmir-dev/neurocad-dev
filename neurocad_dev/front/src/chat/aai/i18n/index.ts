// src/i18n/index.ts

import { useSettings } from '../services/settings.js'
import { ru } from './ru.js'
import { en } from './en.js'
import { zh } from './zh.js'

// Now the type is based on the Russian dictionary
export type TranslationKey = keyof typeof ru
export type TranslationParams = Record<string, string | number>
export type TranslationMessage = { key: TranslationKey; params?: TranslationParams }

export type LinkedMessage = TranslationMessage & {
  type?: 'error'
  link?: { key: TranslationKey; href: string }
}

export const isTranslationKey = (key: unknown): key is TranslationKey =>
  typeof key === 'string' && Object.hasOwn(ru, key)

const createTranslate =
  (messages: Record<TranslationKey, string>) =>
  (key: TranslationKey, params?: TranslationParams): string =>
    (messages[key] || ru[key] || key).replace(/\{(\w+)\}/g, (placeholder, name: string) => {
      const value = params?.[name]
      return typeof value === 'string' || typeof value === 'number' ? String(value) : placeholder
    })

const translators = {
  'ru-RU': createTranslate(ru),
  'zh-CN': createTranslate(zh as any),
  'en-US': createTranslate(en as any),
}

/** Component subscribes to language changes; regular functions read the current language on call */
export const useTranslate = () => useSettings((state) => translators[state.locale as keyof typeof translators] || translators['ru-RU'])

export const translate = (key: TranslationKey, params?: TranslationParams): string =>
  (translators[useSettings.getState().locale as keyof typeof translators] || translators['ru-RU'])(key, params)