/**
 * The campus year by year, for the year slider: when each building, lot and shelter opened, and what is planned.
 * Kept in `campus-history.json` with a source for each date (`docs/indoor-maps.md`, "Campus through the years"). No DOM.
 */
import type { TimelineBucket } from '@pgmaps/geo-toolkit/calculations/timeline'
import { siteToMap, type CampusSite } from './campusSite'

type LngLat = [number, number]
type Source = { title: string; url: string }
export interface Opening {
  id: string
  name: string
  /** The first year it shows. One known only from air photos shows from the first that has it. */
  year: number
  /** When work on it began. Its outline shows from then. */
  from?: number
  note?: string
  source?: Source
  /** What it is on the map: a building's number, parking lots, what stands outdoors (`outdoorPieces.ts`), and marks. */
  building?: string
  lots?: string[]
  pieces?: string[]
  marks?: string[]
}
type Planned = Pick<Opening, 'id' | 'name' | 'note' | 'source'>
export interface CampusHistory {
  opened: Opening[]
  planned: Planned[]
  /** Links drawn as part of an older building that came with a later one, by the later one's number. */
  areas: Record<string, LngLat[]>
}
export const FIRST_YEAR = 1994
export const LAST_YEAR = 2026
/** The step after the last year. */
export const PLANNED = LAST_YEAR + 1

export function readCampusHistory(value: unknown): CampusHistory {
  const file = value as { format?: unknown; version?: unknown } & CampusHistory
  if (file?.format !== 'campus-history' || file.version !== 1) throw Error('The campus history could not be read.')
  const late = file.opened.find(
    ({ year, from = FIRST_YEAR - 9 }) => !(year >= FIRST_YEAR && year <= LAST_YEAR && from < year),
  )
  if (late) throw Error(`The campus history has a year that does not fit: ${late.name}.`)
  return { opened: file.opened, planned: file.planned, areas: file.areas }
}

/** One step for each year, and one for the plan. */
export const historySteps: readonly TimelineBucket[] = Array.from({ length: PLANNED - FIRST_YEAR + 1 }, (_, i) => {
  const year = FIRST_YEAR + i
  const label = year === PLANNED ? 'Plan' : String(year)
  return {
    key: label,
    label: year === PLANNED ? 'Planned' : label,
    tickLabel: label,
    periodStart: true,
    start: new Date(year, 0, 1),
    end: new Date(year + 1, 0, 1),
  }
})

export const openedIn = ({ opened }: CampusHistory, year: number) => opened.filter((item) => item.year === year)
/** How many things opened in each year, by the steps' keys. */
export function openings({ opened }: CampusHistory): ReadonlyMap<string, number> {
  const counts = new Map<string, number>()
  for (const { year } of opened) counts.set(String(year), (counts.get(String(year)) ?? 0) + 1)
  return counts
}

/** What the map leaves out, outlines and adds for one year. */
export interface CampusThen {
  year: number
  /** Numbers of the buildings that were not open yet. */
  buildings: ReadonlySet<string>
  lots: ReadonlySet<string>
  /** Shelters, lights, stairs, ramps and the fire circle that were not there yet, by id. */
  pieces: ReadonlySet<string>
  /** The marks that do show: nobody kept the dates of the others. */
  marks: ReadonlySet<string>
}
export function campusThen(
  { opened }: CampusHistory,
  year: number,
  /** Lights, stairs and ramps to leave out too. */
  bare: ReadonlySet<string> = new Set(),
): CampusThen {
  const later = opened.filter((item) => item.year > year)
  return {
    year,
    buildings: new Set(later.flatMap(({ building }) => building ?? [])),
    lots: new Set(later.flatMap(({ lots }) => lots ?? [])),
    pieces: new Set([...bare, ...later.flatMap(({ pieces }) => pieces ?? [])]),
    marks: new Set(opened.filter((item) => item.year <= year).flatMap(({ marks }) => marks ?? [])),
  }
}

/** The outlines of the buildings that were being built that year. */
export function risingOutlines(
  { opened }: CampusHistory,
  site: CampusSite,
  year: number,
): GeoJSON.FeatureCollection<GeoJSON.MultiPolygon> {
  const rising = new Set(
    opened.flatMap(({ building, from, year: open }) =>
      building && from && from <= year && year < open ? building : [],
    ),
  )
  return {
    type: 'FeatureCollection',
    features: site.buildings
      .filter(({ id }) => rising.has(id))
      .map(({ id, parts }) => ({
        type: 'Feature',
        properties: { id },
        geometry: {
          type: 'MultiPolygon',
          coordinates: parts.map((part) => part.map((ring) => ring.map((at) => siteToMap(site, at) as LngLat))),
        },
      })),
  }
}
