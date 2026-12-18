import type { FetchFn } from '@/lib/state/services'

/**
 * The B.C. air-monitoring CSVs (`docs/bc-air-monitoring-integration.md`). Their own host sends no CORS
 * header, so the page reads them through the Province's public CSV parser, which does, and recovers its
 * JSON from behind the PHP notices it prints first. Every recovered row is checked against the columns
 * the page reads: a changed format fails loudly instead of drawing a wrong map.
 */
export const AIR_CSV_ROOT = 'https://www.env.gov.bc.ca/epd/bcairquality/aqo/csv/'
export const CSV_PARSER = 'https://csv-parser.api.gov.bc.ca/'

export const STREAMS = {
  stations: `${AIR_CSV_ROOT}bc_air_monitoring_stations.csv`,
  aqhi: `${AIR_CSV_ROOT}AQHIWebMap.csv`,
} as const

/** Station and AQHI-area histories share one folder; area files are `AQHI-…` in capitals. */
export const historySource = (id: string) => `${AIR_CSV_ROOT}Hourly_Raw_Air_Data/Station/${id}.csv`

/** History IDs are station EMS IDs (`E315110`, `M108006`, `0450307`) or AQHI areas (`AQHI-WEST_SHORE`), never a path. */
export const HISTORY_ID = /^(?:[A-Z]?\d{3,7}|AQHI-[A-Z_]{2,40})$/

export function parserUrl(source: string): string {
  const url = new URL(CSV_PARSER)
  url.search = new URLSearchParams({ source, format: 'json' }).toString()
  return url.toString()
}

export class SourceFormatError extends Error {
  override name = 'SourceFormatError'
}

export type SourceRow = Record<string, string>

/**
 * The parser's answer is HTML notices, then a JSON array of row objects keyed by the CSV header. Take the
 * array, never the prefix, keep rows with at least one value and require every listed column.
 */
export function recoverParserRows(text: string, required: readonly string[]): SourceRow[] {
  const start = text.indexOf('[{"')
  if (start < 0) {
    if (/^\s*\[\s*\]\s*$/.test(text.slice(text.lastIndexOf('[')))) return []
    throw new SourceFormatError('The CSV parser returned no rows.')
  }
  let data: unknown
  try {
    data = JSON.parse(text.slice(start))
  } catch {
    throw new SourceFormatError('The CSV parser returned rows that are not valid JSON.')
  }
  if (!Array.isArray(data)) throw new SourceFormatError('The CSV parser did not return a list of rows.')
  const rows: SourceRow[] = []
  for (const item of data) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const row: SourceRow = {}
    let filled = false
    for (const [key, value] of Object.entries(item as Record<string, unknown>)) {
      const text = value == null ? '' : String(value)
      row[key] = text
      if (text.trim()) filled = true
    }
    if (filled) rows.push(row)
  }
  if (rows.length) {
    const missing = required.filter((column) => !(column in rows[0]))
    if (missing.length) throw new SourceFormatError(`The source no longer has ${missing.join(', ')}.`)
  }
  return rows
}

export interface SourceRead {
  rows: SourceRow[]
  /** Where the rows came from: the live parser, or the bundled snapshot after the parser failed. */
  via: 'parser' | 'snapshot'
  source: string
  error?: string
}

export async function readSource(
  source: string,
  required: readonly string[],
  fetch: FetchFn,
  signal?: AbortSignal,
): Promise<SourceRow[]> {
  const response = await fetch(parserUrl(source), { signal })
  if (!response.ok) throw new Error(`The CSV parser answered ${response.status}.`)
  return recoverParserRows(await response.text(), required)
}
