import type { BasinReading } from '../../maps/drought/constants'
import type { MapCamera } from './links'
import type { Place } from './places'

export type Reading = number | null
export type Series = { label: string; unit: string; values: Reading[] }
export type Departure = { minutes: number; route: string; name: string; to: string; exact: boolean; pickup: string }
export type StoryChapter = {
  kicker?: string
  document?: string[]
  title: string
  label: string
  text: string
  paragraphs?: string[]
  focus?: string
  callout: string
  camera?: MapCamera
}
export type ReportTrend = {
  coverage?: string
  from: string
  to: string
  category: string
  dates: string[]
  values: number[]
  stride: number
}
export type ToolData = {
  well?: import('../../maps/pgdata/bcerData').WellFacts
  icbc?: { count: number; dataset: string; match: string; municipality: string; byType?: Record<string, number> }
  wars?: { year: number; quantity: number; month: number | null }
  flood?: { mode: import('../../maps/pgdata/floodData').FloodPointMode; score: number; updated: string }
  water?: {
    id: string
    name: string
    city: string
    unique: boolean
    type?: string
    kinds?: import('../../maps/pgdata/water/noticeKinds').WaterNoticeKind[]
    /** Mapped far from its own town, so it is left out of a count by area. */
    misplaced?: true
  }
  assessed?: Reading
  assessmentHistory?: number[]
  parcel?: { land: Reading; building: Reading; category: import('../../maps/bcassessment/types').PropertyCategory }
  pid?: string
  assessmentId?: string
  yearBuilt?: number
  trend?: ReportTrend
  hours?: [string, number][]
  profile?: number[]
  chapters?: StoryChapter[]
  schedule?: { date: string; rows: Departure[] }
  boundary?: import('./boundaries').AreaLevel
  annualPm25?: Reading
  lab?: {
    kind: 'index' | 'density' | 'correlate'
    value: Reading
    y?: number
    id?: string
    axis?: { title: string; unit: string; x?: string; y?: string; yUnit?: string; residual?: boolean }
    residual?: number
    cluster?: {
      variable: string
      classification: import('../../maps/scorebuilder/lib/spatialPatternView').ClusterMapClass
      localI: Reading
      p: Reading
      fdr: boolean
    }
  }
  station?: { id: string; network: string; pm25?: Reading; humidity?: Reading }
  community?: { label: string; cuts: number[]; value: number }
  stop?: string
  route?: string
  // Scheduled IDs are used by Departures. Keep display numbers and bay
  // assignments separately so an offline map can rebuild the diagram.
  routeShortName?: string
  stopRoutes?: string[]
  stopCity?: import('../../maps/pgdata/transit/network').StopInventory
  exchange?: string
  story?: string
  guide?: {
    file: string
    kind: string
    revision?: string
    updated?: string
    weights?: { label: string; value: number }[]
    source: string
    metrics: string[]
    resources?: Pick<import('../projectTypes').ProjectPackage, 'details' | 'links' | 'owner' | 'status' | 'files'>
  }
  charger?: { network?: string; access?: string; connectors: string[]; fast: number | null; level2: number | null }
  monitoring?: {
    id: string
    type?: string
    permits: string
    holders: string
    latest?: string
    visits: number
    observations: number
    watershed: string
    established?: string
    closed?: string
  }
  day?: string
  geoUid?: string
  census?: Reading[]
  ages?: Reading[]
  air?: Series[]
  drought?: BasinReading[]
  facility?: { address: string; category: string }
  inspections?: { date: string; rating: string; critical: Reading; other: Reading; findings: string[] }[]
}
export type MapFilter =
  | { kind: 'ev'; connector: string; speed: string }
  | { kind: 'crime'; category: string; from: string; to: string }

export function matches(place: Place, filter?: MapFilter) {
  if (!filter) return true
  if (filter.kind === 'ev') {
    const station = place.facts?.charger
    return (
      !!station &&
      (!filter.connector || station.connectors.includes(filter.connector)) &&
      (!filter.speed || ((filter.speed === 'DC fast' ? station.fast : station.level2) ?? 0) > 0)
    )
  }
  const day = place.facts?.day
  return !!day && day >= filter.from && day <= filter.to && (!filter.category || place.title === filter.category)
}

export function filterTitle(f: MapFilter) {
  return f.kind === 'ev'
    ? [f.connector, f.speed].filter(Boolean).join(' · ')
    : [f.category, f.from + ' – ' + f.to].filter(Boolean).join(' · ')
}

export const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function reading(v: unknown): Reading {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

export function canueSeries(row: Record<string, number>): Series[] {
  return [
    ['PM2.5', 'aqfpm_01__pm25_', 'µg/m³'],
    ['Ozone · 8-hour', 'aqozn_8h__o3_8h_', 'ppb'],
    ['Ozone · mean', 'aqozn_mn__o3_mn_', 'ppb'],
  ].map(([label, prefix, unit]) => ({
    label,
    unit,
    values: months.map((m) => reading(row[prefix + m.toLowerCase() + '_23'])),
  }))
}

export function align(rows: BasinReading[], other?: BasinReading[]) {
  const byDate = (data?: BasinReading[]) => new Map(data?.map(([d, value]) => [d, value]))
  const a = byDate(rows)
  const b = byDate(other)
  const dates = Array.from(new Set([...a.keys(), ...b.keys()])).sort()
  return { dates, first: dates.map((d) => a.get(d) ?? null), second: other && dates.map((d) => b.get(d) ?? null) }
}

export function dailyCounts(rows: Place[], from: string, to: string) {
  const counts = new Map<string, number>()
  for (const { facts } of rows) {
    const d = facts?.day
    if (d) counts.set(d, (counts.get(d) ?? 0) + 1)
  }
  const dates: string[] = []
  // Use calendar days, including days without reports. Bound the display for long archives.
  const day = 86400000
  const start = Date.parse(from),
    end = Date.parse(to)
  const stride = Math.max(1, Math.ceil((end - start + day) / day / 60))
  const values: number[] = []
  for (let t = start; t <= end; t += day * stride) {
    dates.push(new Date(t).toISOString().slice(0, 10))
    values.push(0)
  }
  for (const [d, count] of counts) {
    const i = Math.floor((Date.parse(d) - start) / day / stride)
    if (i >= 0 && i < values.length && d <= to) values[i] += count
  }
  return { dates, values, stride }
}

export type AgeData = { vectors: string[]; data: Record<string, Reading[]> }
/** 2021 Census total-population vectors. Keep suppressed values distinct from a reported zero. */
export function ageGroups(ages: AgeData, id: string) {
  const data = ages.data[id]
  return ['v_CA21_11', 'v_CA21_68', 'v_CA21_251'].map((vector) => reading(data?.[ages.vectors.indexOf(vector)]))
}
