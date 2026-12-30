import { crc32 } from '@/lib/bytes'
import { int, list, oneOf, strictObject, text } from '@/lib/jsonGuards'
import type { CityData } from '../sceneData'

export type CompletionRecord = { index: number; year: number; type: string }
export type CompletionData = { asOf: string; citywide: number; records: CompletionRecord[] }

export const completionTypes = [
  'Single-family',
  'Multi-family',
  'Duplex',
  'Commercial',
  'Industrial',
  'Institutional',
  'Mobile home',
] as const

/** Bind the file to both the exact ordered civic index and the retained rows.
 * This detects stale builds without copying any civic labels into the supplement. */
export function completionKey(data: CityData, sheet: CompletionData) {
  const values = [
    data.asOf,
    data.origin,
    data.bounds,
    data.addresses.map(({ name, at }) => [name, ...at]),
    sheet.asOf,
    sheet.citywide,
    sheet.records.map(({ index, year, type }) => [index, year, type]),
  ]
  return crc32(new TextEncoder().encode(JSON.stringify(values)))
    .toString(16)
    .padStart(8, '0')
}

/** An optional file can be missing or belong to a different scene edition.
 * Repeated identical rows are separate permits at one civic label. */
export function readCompletions(data: CityData, raw: unknown): CompletionData | null {
  if (!raw) return null
  try {
    const file = strictObject(raw, 'Permit completions', [
      'asOf',
      'citywide',
      'records',
      'sceneAsOf',
      'addresses',
      'labels',
      'matched',
      'checksum',
    ])
    if (file.sceneAsOf !== data.asOf || file.addresses !== data.addresses.length) return null
    const asOf = text(file.asOf, 'Completion extract date', 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || new Date(asOf).toISOString().slice(0, 10) !== asOf) return null
    const latest = Number(asOf.slice(0, 4))
    const citywide = int(file.citywide, 'Completed permits', 1, 1000000)
    const records = list(file.records, 'Matched completions', citywide, 1).map((item) => {
      const row = strictObject(item, 'Completion', ['index', 'year', 'type'])
      return {
        index: int(row.index, 'Civic label', 0, data.addresses.length - 1),
        year: int(row.year, 'Completion year', 2012, latest),
        type: oneOf(row.type, 'Permit category', completionTypes),
      }
    })
    if (file.matched !== records.length || file.labels !== new Set(records.map((r) => r.index)).size) return null
    const sheet = { asOf, citywide, records }
    return file.checksum === completionKey(data, sheet) ? sheet : null
  } catch {
    return null
  }
}
