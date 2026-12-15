import { cityNames, regionCodes, regionNameOverrides, provinceNames } from './locationData.js'

export { regionCodes } from './locationData.js'

export const provinces = Object.entries(provinceNames).map(([code, name]) => ({
  code,
  name,
  cities: Object.entries(cityNames)
    .filter(([city]) => city.startsWith(code.slice(0, 2)))
    .map(([code, name]) => ({ code, name })),
}))

export type UserLocation = {
  region: string
  province?: string
  city?: string
}

const regions = new Set(regionCodes)

// Названия стран/регионов для любого языка интерфейса.
// Раньше словарь был только для zh-CN и en-US: при русском интерфейсе
// (ru-RU) обращение к regionNameOverrides['ru-RU'] падало с ошибкой
// «reading 'AD'» и окно настроек полностью ломалось.
const OVERRIDE_LOCALES = new Set(['zh-CN', 'en-US'])

const displayNamesCache = new Map<string, Intl.DisplayNames | null>()

const getDisplayNames = (uiLocale: string): Intl.DisplayNames | null => {
  // Intl.DisplayNames говорит на своём языке, поэтому для русского
  // интерфейса берём ru, для китайского — zh-CN и так далее.
  const lang = uiLocale.split('-')[0]
  const key = lang || 'en'
  if (displayNamesCache.has(key)) {
    return displayNamesCache.get(key) ?? null
  }
  let names: Intl.DisplayNames | null = null
  try {
    names = new Intl.DisplayNames([key], { type: 'region' })
  } catch {
    names = null
  }
  displayNamesCache.set(key, names)
  return names
}

export const getRegionName = (code: string, locale: string): string => {
  if (!regions.has(code)) {
    return ''
  }
  const overrides = OVERRIDE_LOCALES.has(locale)
    ? regionNameOverrides[locale as 'zh-CN' | 'en-US']
    : undefined
  const fromOverrides = overrides?.[code]
  if (fromOverrides) {
    return fromOverrides
  }
  try {
    const names = getDisplayNames(locale)
    const label = names?.of(code)
    if (label && label !== code) {
      return label
    }
  } catch {
    // Intl может бросить на невалидном коде — падать из-за этого нельзя
  }
  return code
}

export const normalizeLocation = (value: unknown): UserLocation | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  const location = value as Record<string, unknown>
  const { region, province, city } = location
  if (typeof region !== 'string' || !regions.has(region)) {
    return null
  }
  if (region !== 'CN') {
    return { region }
  }
  if (province === undefined) {
    return city === undefined ? { region } : null
  }
  const selectedProvince = provinces.find((item) => item.code === province)
  if (!selectedProvince) {
    return null
  }
  if (city === undefined) {
    return { region, province: selectedProvince.code }
  }
  const selectedCity = selectedProvince.cities.find((item) => item.code === city)
  return selectedCity ? { region, province: selectedProvince.code, city: selectedCity.code } : null
}
