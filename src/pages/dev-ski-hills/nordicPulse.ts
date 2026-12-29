/** Read a saved, authorised Otway report. No network, DOM or execution of the page's scripts.
 * The local demo command and the browser's file picker use the same allowlist. */
import { distinct, int, list, object, text, type JsonObject } from '../../lib/jsonGuards.ts'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import type { Rating } from './skiHill'

/** These are the source's 14-day classes. In particular, "tenDaysAgo" starts at day eleven. */
export const AGE_BANDS = {
  today: { label: 'Today', color: '#6ab547' },
  oneDayAgo: { label: '1–3 days ago', color: '#fec01e' },
  fourDaysAgo: { label: '4–6 days ago', color: '#ee7000' },
  sevenDaysAgo: { label: '7–10 days ago', color: '#ee2d00' },
  tenDaysAgo: { label: '11–14 days ago', color: '#550000' },
  twoWeeksAgo: { label: 'Over 14 days ago', color: '#000000' },
  unknown: { label: 'Unreported', color: '#94a3b8' },
} as const
export type Age = keyof typeof AGE_BANDS
export interface Grooming {
  last: string | null
  shares: Partial<Record<Age, number>>
}
export interface NordicSummary {
  distance: number
  groomed: Grooming
  trackset: Grooming
}
export interface NordicSection {
  way: number
  groomed: Age
  trackset: Age
}
export interface NordicTrail extends NordicSummary {
  id: string
  name: string
  route: boolean
  status: 'open' | 'closed' | 'unknown'
  hazard: boolean
  rating: Rating | null
  activities: string[]
  lit: boolean | null
  dogs: boolean | null
  technique: string | null
  ascent: number
  descent: number
  low: number
  high: number
  start: number
  end: number
  parts: Array<NordicSection & { line: GroundPoint[] }>
  /** Sections explicitly listed by the club but outside its continuous profile. */
  untraced?: NordicSection[]
}
export interface NordicReport {
  updated: string
  /** A single example has no club totals. */
  total: NordicSummary | null
  trails: NordicTrail[]
}

function numberIn(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !(value >= min && value <= max)) throw Error('Invalid trail measurement.')
  return value
}

function timestamp(value: unknown) {
  const date = text(value, 'Timestamp', 32)
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    !new Date(date).toISOString().startsWith(date.slice(0, 19))
  )
    throw Error('Invalid report time.')
  return date
}

const age = (value: unknown): Age =>
  typeof value === 'string' && Object.hasOwn(AGE_BANDS, value) ? (value as Age) : 'unknown'

function grooming(last: unknown, groups: unknown): Grooming {
  const shares: Grooming['shares'] = {}
  let sum = 0
  for (const value of list(object(groups ?? {}, 'Grooming')['14d'] ?? [], 'Distance shares', 20)) {
    const row = object(value, 'Distance share')
    const key = age(row.id)
    const percent = numberIn(row.percent, 0, 100)
    sum += percent
    shares[key] = (shares[key] ?? 0) + percent
  }
  // Source percentages are rounded. An incomplete breakdown stays incomplete.
  if (sum > 100.1) throw Error('Distance shares exceed 100%.')
  return { last: last == null ? null : timestamp(last), shares }
}

function summary(row: JsonObject): NordicSummary {
  return {
    distance: numberIn(row.distance, 1, 200000),
    groomed: grooming(row.lastGroomedClass === 'not-groomed' ? null : row.lastGroomed, row.lgg),
    trackset: grooming(row.lastGroomedTrackSetClass === 'not-groomed' ? null : row.lastGroomedTrackSet, row.lggTr),
  }
}

function sectionAges(rows: unknown) {
  const ages = new Map<number, Age>()
  for (const value of list(rows ?? [], 'Section times')) {
    const row = object(value, 'Section')
    const id = int(row.id, 'Section ID', -1, Number.MAX_SAFE_INTEGER)
    if (id > 0) ages.set(id, age(row['14d']))
  }
  return ages
}

function point(value: unknown): GroundPoint {
  const [lng, lat, height] = list(value, 'Profile sample', 4, 3)
  return [numberIn(lng, -122.93, -122.82), numberIn(lat, 53.93, 53.99), numberIn(height, 400, 1000)]
}

function trail(row: JsonObject): NordicTrail {
  const id = text(row._id, 'Trail ID', 64)
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw Error('Invalid trail ID.')
  const elevation = object(row.elevation, 'Elevation')
  const groomed = sectionAges(row.waypointsLastGroomedRendered)
  const trackset = sectionAges(row.waypointsLastGroomedTrackSetRendered)
  const section = (way: number): NordicSection => ({
    way,
    groomed: groomed.get(way) ?? 'unknown',
    trackset: trackset.get(way) ?? 'unknown',
  })
  const parts = list(elevation.ways, 'Profile sections', 500, 1).map((value) => {
    const part = object(value, 'Profile section')
    const way = int(part.id, 'Section ID', -1, Number.MAX_SAFE_INTEGER)
    const line = list(part.ele, 'Profile samples', 10000, 2).map(point)
    return { ...section(way), line }
  })
  const traced = new Set(parts.map((p) => p.way))
  const listed = list(row.waypoints ?? [], 'Trail sections', 500).map((way) =>
    int(way, 'Section ID', -1, Number.MAX_SAFE_INTEGER),
  )
  const untraced = [...new Set(listed)].filter((way) => way > 0 && !traced.has(way)).map(section)
  const rating = row['piste:difficulty']
  const low = numberIn(elevation.low, 400, 1000)
  const names = object(row.names ?? {}, 'Names')
  return {
    ...summary(row),
    id: 'nordic-' + id,
    name: text(names.en || row.name, 'Trail name'),
    route: row.type === 'route',
    status: row.open === true ? 'open' : row.open === false ? 'closed' : 'unknown',
    hazard: row.hazard === true,
    rating:
      rating === 'easy' || rating === 'intermediate' || rating === 'advanced' || rating === 'expert' ? rating : null,
    activities: list(row.activities ?? [], 'Activities', 20).map((item) => text(item, 'Activity', 50)),
    lit: typeof row.lit === 'boolean' ? row.lit : null,
    dogs: typeof row.dog === 'boolean' ? row.dog : null,
    technique:
      row.trackType === 'sk-cl'
        ? 'Skate and classic'
        : row.trackType === 'cl'
          ? 'Classic'
          : row.trackType === 'sk'
            ? 'Skate'
            : null,
    ascent: numberIn(elevation.asc, 0, 10000),
    descent: numberIn(elevation.dsc, 0, 10000),
    low,
    high: numberIn(elevation.high, low, 1000),
    start: parts[0].line[0][2],
    end: parts.at(-1)!.line.at(-1)![2],
    parts: row.hideMap ? [] : parts,
    untraced: row.hideMap ? [] : untraced,
  }
}

export function readOtwayReport(html: string): NordicReport {
  const state = /<script\b[^>]*\bid=["']ng-state["'][^>]*>([\s\S]*?)<\/script>/i.exec(html)?.[1]
  if (!state) throw Error('The saved page has no Nordic Pulse report.')
  // Transfer-state keys vary. Identify the two responses by the exact club and resource.
  const base = 'https://api.nordic-pulse.com/v3/ski-areas/BC-CaledoniaNordic'
  const entries = Object.values(object(JSON.parse(state), 'Page data'))
  function body(path: string) {
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object' || !('u' in entry) || !('b' in entry)) continue
      if (typeof entry.u === 'string' && entry.u.split('?')[0] === base + path) return object(entry.b, 'Club data')
    }
    throw Error('Choose a saved Caledonia Nordic report.')
  }
  const area = body('')
  if (area.clubId !== 'BC-CaledoniaNordic' || area.timezone !== 'America/Vancouver') throw Error('Wrong ski area.')
  const data = body('/data-npw')
  // Do not paint an open trail across an unhandled temporary closure.
  if (list(data.closures ?? [], 'Closures').length) throw Error('Check temporary closures on Nordic Pulse.')
  const trails = list(data.trails, 'Trails', 500, 1)
    .map((value) => object(value, 'Trail'))
    .filter((row) => !row.hide && (row.type === 'trail' || row.type === 'route'))
    .map(trail)
  if (!trails.some((t) => t.parts.length)) throw Error('No mapped trails in this report.')
  // Keep local files within the map's point budget, including when framing the entire network.
  const samples = trails.reduce((n, trail) => n + trail.parts.reduce((m, part) => m + part.line.length, 0), 0)
  if (samples > 30000) throw Error('Too many profile samples.')
  distinct(
    trails.map((t) => t.id),
    'Duplicate trail IDs.',
  )
  return { updated: timestamp(area.updatedAt), total: summary(area), trails }
}
