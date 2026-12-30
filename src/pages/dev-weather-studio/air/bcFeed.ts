import { parseCsvRecords } from '@/lib/parseCsv'
import { HOUR } from '../time'

// The Province's CSV host does not support CORS. Its public parser does.
export const parserUrl = (source: string) =>
  `https://csv-parser.api.gov.bc.ca/?${new URLSearchParams({ source, format: 'json' })}`

export const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
export const reading = (value: unknown, max = Infinity) => {
  const raw = text(value)
  const number = Number(raw)
  return raw && Number.isFinite(number) && number >= 0 && number <= max ? number : null
}

/** DATE_PST uses a fixed UTC−8 even when the local display column shows daylight time. */
export function observedAt(value: unknown): number | null {
  const raw = text(value)
  if (!/^\d{4}-\d\d-\d\d [0-2]\d:[0-5]\d$/.test(raw)) return null
  const local = Date.parse(`${raw.replace(' ', 'T')}:00Z`)
  if (!Number.isFinite(local) || new Date(local).toISOString().slice(0, 16).replace('T', ' ') !== raw) return null
  return local + 8 * HOUR
}

export function rowsFor(body: string, required: string[], snapshot = false): Record<string, unknown>[] {
  // The parser sometimes prepends HTML notices. Only decode the trailing JSON.
  const start = body.search(/\[\s*\{/)
  const rows: unknown = snapshot ? parseCsvRecords(body) : start < 0 ? [] : JSON.parse(body.slice(start))
  if (
    !Array.isArray(rows) ||
    !rows[0] ||
    !required.every((key) => Object.prototype.hasOwnProperty.call(rows[0], key))
  ) {
    throw new Error('The BC air monitoring feed is missing required fields.')
  }
  return rows.filter((row) => row && typeof row === 'object' && !Array.isArray(row))
}

export function timed(signal: AbortSignal) {
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : signal
}

export async function request(url: string, signal: AbortSignal) {
  // Skip requests superseded by a same-tick selection or StrictMode remount.
  await Promise.resolve()
  signal.throwIfAborted()
  const response = await fetch(url, { signal: timed(signal), cache: 'no-store' })
  if (!response.ok) throw new Error(`BC air monitoring feed returned ${response.status}.`)
  const body = await response.text()
  signal.throwIfAborted()
  return body
}
