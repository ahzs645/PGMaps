/** Reading values nobody has checked yet: each comes back clean and within bounds, or not at all. Pure and DOM-free. */
import { asRecord, cleanText } from '../library/model'
import type { LngLat, MoneyIn, TripLink, TripPhoto } from './model'

/** The longest title, and the longest text. */
export const TITLE = 200
export const TEXT = 4000

export const list = (value: unknown, limit: number): unknown[] =>
  Array.isArray(value) ? (value as unknown[]).slice(0, limit) : []
export const finite = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined
export const inside = (value: unknown, low: number, high: number): number | undefined => {
  const number = finite(value)
  return number === undefined || number < low || number > high ? undefined : number
}
export const whole = (value: unknown, low: number, high: number) => {
  const number = inside(value, low, high)
  return number === undefined ? undefined : Math.round(number)
}
export const text = (value: unknown, max = TEXT) => cleanText(value, max, true) || undefined
export const title = (value: unknown) => cleanText(value, TITLE)
export const isKey = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[\w.-]{1,80}$/.test(value) &&
  !['__proto__', 'constructor', 'prototype'].includes(value)
export const clock = (value: unknown) =>
  typeof value === 'string' && /^([01]\d|2[0-3]|3[0-5]):[0-5]\d$/.test(value) ? value : undefined

export function readDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return undefined
  const time = Date.parse(value + 'T00:00:00Z')
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? value : undefined
}

export function readLngLat(value: unknown): LngLat | undefined {
  const [lng, lat] = list(value, 2)
  const at = [inside(lng, -180, 180), inside(lat, -85, 85)]
  return at[0] === undefined || at[1] === undefined ? undefined : [at[0], at[1]]
}

/** Only a web address: a file may come from anyone, and its links are offered to click. */
export function readUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 4000) return undefined
  try {
    return ['https:', 'http:'].includes(new URL(value).protocol) ? value : undefined
  } catch {
    return undefined
  }
}

/** Drops the fields that came out undefined, so a file says only what it knows. */
export function filled<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T
}
export const some = <T>(items: T[]): T[] | undefined => (items.length ? items : undefined)
export const readAll = <T>(value: unknown, limit: number, read: (entry: Record<string, unknown>) => T | null): T[] =>
  list(value, limit).flatMap((entry) => {
    const record = asRecord(entry)
    const item = record && read(record)
    return item ? [item] : []
  })
export function readMap<T>(value: unknown, limit: number, read: (entry: unknown, key: string) => T | undefined) {
  const out: Record<string, T> = {}
  for (const [key, entry] of Object.entries(asRecord(value) ?? {}).slice(0, limit)) {
    const item = isKey(key) ? read(entry, key) : undefined
    if (item !== undefined) out[key] = item
  }
  return out
}

export const readLinks = (value: unknown, limit = 20) =>
  readAll<TripLink>(value, limit, (link) => {
    const url = readUrl(link.url)
    return url ? { title: title(link.title) || new URL(url).hostname, url } : null
  })

export function readPhoto(photo: Record<string, unknown>): TripPhoto | null {
  const src = typeof photo.src === 'string' ? photo.src : ''
  const inPackage = /^[^:?#\\]+\.(jpe?g|png|webp|gif|avif)$/i.test(src) && !src.split('/').includes('..')
  if (!inPackage && !/^https:\/\//.test(src)) return null
  return filled({ src, title: title(photo.title), credit: text(photo.credit, TITLE), source: readUrl(photo.source) })
}

export const readMoneyIn = (value: Record<string, unknown>): MoneyIn => ({
  currency: readCurrency(value.currency),
  rate: inside(value.rate, 1e-6, 1e6),
})

export const readFacts = (value: unknown) =>
  some(
    list(value, 20).flatMap((fact): [string, string][] => {
      const [label, words] = list(fact, 2).map((part) => cleanText(part, 500))
      return label && words ? [[label, words]] : []
    }),
  )

export const readCurrency = (value: unknown) =>
  typeof value === 'string' && /^[A-Z]{3}$/.test(value) ? value : undefined
