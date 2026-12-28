import { useMemo } from 'react'
import { useFetchData } from '@/hooks/useFetchData'
import {
  CLIMATE_HEALTH_DATA_PATH,
  CLIMATE_HEALTH_INDICATOR_KEYS,
  type ClimateHealthRegion,
} from '../constants/climateHealthMetrics'

/** One dissemination area of the climate-health release: where it is, and its indicator values. */
export interface ClimateHealthDaRow {
  dauid: string
  /** Health authority code: 1 Interior, 2 Fraser, 3 Vancouver Coastal, 4 Island, 5 Northern. */
  ha: string
  cma: string
  population: number
  values: Record<string, number | null>
}

interface ClimateHealthDocument {
  schemaVersion?: number
  das?: { columns?: string[]; rows?: unknown[][] }
}

const EMPTY_ROWS: ReadonlyMap<string, ClimateHealthDaRow> = new Map()

/** Whether a dissemination area belongs to a climate-health region (the groups the report scored within). */
export function inClimateHealthRegion(row: Pick<ClimateHealthDaRow, 'ha' | 'cma'>, region: ClimateHealthRegion) {
  if (region === 'vchFh') return row.ha === '2' || row.ha === '3'
  if (region === 'northern') return row.ha === '5'
  if (region === 'princeGeorge') return row.cma === '970'
  return true
}

/** The release's column table as rows by DAUID; anything malformed is skipped rather than guessed. */
export function parseClimateHealthDocument(payload: unknown): Map<string, ClimateHealthDaRow> {
  const rows = new Map<string, ClimateHealthDaRow>()
  const document = (payload && typeof payload === 'object' ? payload : {}) as ClimateHealthDocument
  const columns = document.das?.columns
  if (document.schemaVersion !== 1 || !Array.isArray(columns) || !Array.isArray(document.das?.rows)) return rows
  const at = (name: string) => columns.indexOf(name)
  const dauidAt = at('dauid')
  const haAt = at('ha')
  const cmaAt = at('cma')
  const populationAt = at('population')
  const indicatorAt = CLIMATE_HEALTH_INDICATOR_KEYS.map((key) => [key, at(key)] as const)
  for (const entry of document.das.rows) {
    if (!Array.isArray(entry)) continue
    const dauid = String(entry[dauidAt] ?? '').trim()
    if (!dauid) continue
    const values: Record<string, number | null> = {}
    for (const [key, index] of indicatorAt) {
      const value = index >= 0 ? entry[index] : null
      values[key] = typeof value === 'number' && Number.isFinite(value) ? value : null
    }
    const population = Number(entry[populationAt])
    rows.set(dauid, {
      dauid,
      ha: String(entry[haAt] ?? ''),
      cma: String(entry[cmaAt] ?? ''),
      population: Number.isFinite(population) ? population : 0,
      values,
    })
  }
  return rows
}

/**
 * The climate-health indicators by DAUID while `enabled`. Built by bcdatamapper's
 * `datascrapers/health/climate-health-vulnerability` and synced into `/data/climate-health`;
 * `optional` covers a checkout without it, as a 404 or the static host's HTML page.
 */
export function useClimateHealthData(enabled: boolean) {
  const { data, loading, error } = useFetchData<unknown>(CLIMATE_HEALTH_DATA_PATH, { enabled, optional: true })
  const rowsByDauid = useMemo(() => (data ? parseClimateHealthDocument(data) : EMPTY_ROWS), [data])
  return { rowsByDauid: enabled ? rowsByDauid : EMPTY_ROWS, loading: enabled && loading, error: enabled ? error : null }
}
