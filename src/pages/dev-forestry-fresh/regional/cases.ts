import type { Site } from '../navigation'

export type { Site }
type Area = '24' | '26'
type Regions<T> = { regions: Record<Area, T & { name: string }>; sources: Record<string, string> }

export interface MachineDay {
  scenario: string
  day: number
  feller_buncher: number
  grapple_skidder: number
  processor: number
  loader: number
  assignments: number
}

interface Schedule {
  machines: number
  units: number
  landings: number
  assignments: number
  strategic_blocks?: number
  active_days: number
  horizon_days: number
  delivered_m3: number
  source: string
}

export interface CrewData {
  days: MachineDay[]
  landingTable: Array<Record<'landing_id' | 'units' | 'machines' | 'machine_days' | 'last_day' | 'terminal_m3', string>>
  regions: Regions<{ first_year: Record<string, Schedule | { assignments: null }> }>
}

interface Location {
  id: string
  lon: number
  lat: number
}

export interface Allocation {
  closed: string | null
  volume: number
  cost: number
  change: number
  mean_km: number
  flows: Array<{
    block: string
    facility: string
    m3: number
    km: number
    potential: number
    bridge: number
    cost: number
  }>
}

export interface MillStudy {
  points: Array<Location & { share: number }>
  mills: Array<Location & { city: string; cap: number; proxy: boolean }>
  models: Allocation[]
  shape: GeoJSON.Polygon
}

export interface MillData {
  mills: Record<Area, MillStudy>
  regions: Regions<{
    tactical: {
      period: string
      sample_blocks: number
      eligible_pool: number
      candidate_area_ha: number
      annual_target_m3: number
      mills: number
      connector_km: number
    }
    sources: Record<string, string>
  }>
}

export const tsa = { pg: '24', q: '26' } as const

export function schedules(site: Site, data: CrewData) {
  // The upstream PG base case timed out. Only the independent replay has assignments.
  const regions = data.regions.regions
  const choices =
    site === 'pg'
      ? [{ id: 'pg_case', name: 'Independent replay', plan: regions['24'].first_year.pg_case }]
      : [
          { id: 'base_case', name: 'Base case', plan: regions['26'].first_year.base_case },
          { id: 'level_75', name: '75%', plan: regions['26'].first_year.level_75 },
          { id: 'level_50', name: '50%', plan: regions['26'].first_year.level_50 },
        ]
  return choices.flatMap(({ id, name, plan }) => {
    if (plan?.assignments == null) return []
    const days = data.days.filter((d) => d.scenario === id).sort((a, b) => a.day - b.day)
    return days.length ? [{ id, name, plan, days }] : []
  })
}

export function allocations(study: MillStudy, unavailable: string | null) {
  const base = study.models.find((m) => m.closed === null)
  const model = study.models.find((m) => m.closed === unavailable)
  if (!base || !model) return null
  const receipts = (m: Allocation, id: string) => m.flows.reduce((sum, f) => (f.facility === id ? sum + f.m3 : sum), 0)
  const rows = study.mills.map((m) => {
    const original = receipts(base, m.id)
    const received = receipts(model, m.id)
    return { ...m, original, received, delta: received - original }
  })
  return { base, model, rows }
}

export const display = (n: number, digits = 0) =>
  n.toLocaleString('en-CA', { maximumFractionDigits: digits, minimumFractionDigits: digits })
