/**
 * What the Province's geological map (BC Digital Geology, on DataBC) has under a report's holes: its faults and its
 * rock units. Free of DOM access; `useMapped.ts` reads it.
 */
import { pointInPolygons } from '@/lib/geo/pointInRing'
import type { Site } from './sites'

export const FAULTS = {
  layer: 'pub:WHSE_MINERAL_TENURE.GEOL_FAULT_LINE',
  propertyName: 'GEOMETRY,FAULT_ID,FAULT_TYPE',
  sortBy: 'FAULT_ID',
} as const
export const UNITS = {
  layer: 'pub:WHSE_MINERAL_TENURE.GEOL_BEDROCK_UNIT_POLY_SVW',
  propertyName:
    'GEOMETRY,STRATIGRAPHIC_NAME,ROCK_TYPE_DESCRIPTION,ORIGINAL_DESCRIPTION,STRATIGRAPHIC_AGE_NAME,MAXIMUM_AGE_VALUE,MINIMUM_AGE_VALUE',
  sortBy: 'BEDROCK_UNIT_ID',
} as const

/** Degrees the box is rounded out to, about 3 to 5 km: it says which district is asked about, not where holes are. */
const ROUND_TO = 0.05
/** A box wider than this is holes from all over, with no one patch of ground to read. */
const WIDEST = 0.5

/** The filter for the ground round these holes, or null where there is no one patch. */
export function boxFilter(sites: readonly Pick<Site, 'lon' | 'lat'>[]): string | null {
  if (!sites.length) return null
  const [lons, lats] = [sites.map(({ lon }) => lon), sites.map(({ lat }) => lat)]
  const down = (values: number[]) => (Math.floor(Math.min(...values) / ROUND_TO) * ROUND_TO).toFixed(2)
  const up = (values: number[]) => (Math.ceil(Math.max(...values) / ROUND_TO) * ROUND_TO).toFixed(2)
  const box = [down(lons), down(lats), up(lons), up(lats)]
  if (Number(box[2]) - Number(box[0]) > WIDEST || Number(box[3]) - Number(box[1]) > WIDEST) return null
  return `BBOX(GEOMETRY,${box.join(',')},'EPSG:4326')`
}

type Feature = { geometry: { type: string; coordinates?: unknown } | null; properties: Record<string, unknown> | null }
type Line = [number, number][]

export interface MappedUnit {
  name: string
  rock: string
  age: string
  /** What the map says of it in full. */
  about: string
  /** Millions of years, NaN where the map gives none. */
  oldest: number
  youngest: number
}

const unitOf = (properties: Feature['properties']): MappedUnit => {
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  const years = (value: unknown) => (typeof value === 'number' ? value : NaN)
  return {
    name: text(properties?.STRATIGRAPHIC_NAME),
    rock: text(properties?.ROCK_TYPE_DESCRIPTION),
    age: text(properties?.STRATIGRAPHIC_AGE_NAME),
    about: text(properties?.ORIGINAL_DESCRIPTION),
    oldest: years(properties?.MAXIMUM_AGE_VALUE),
    youngest: years(properties?.MINIMUM_AGE_VALUE),
  }
}
export const unitsOf = (features: readonly Feature[]) => features.map(({ properties }) => unitOf(properties))

/** The mapped unit at a place. */
export function unitAt(features: readonly Feature[], { lon, lat }: Pick<Site, 'lon' | 'lat'>): MappedUnit | null {
  const found = features.find(({ geometry }) => {
    const parts =
      geometry?.type === 'Polygon'
        ? [geometry.coordinates as Line[]]
        : geometry?.type === 'MultiPolygon'
          ? (geometry.coordinates as Line[][])
          : []
    return pointInPolygons(lon, lat, parts)
  })
  return found ? unitOf(found.properties) : null
}
