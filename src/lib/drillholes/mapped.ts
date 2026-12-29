/**
 * What the Province's geological map (BC Digital Geology, on DataBC) has under a report's holes: its faults and its
 * rock units. Free of DOM access; `useMapped.ts` reads it.
 */
import { pointInPolygons } from '@/lib/geo/pointInRing'
import { eastOf, southOf, type Frame } from './geometry'
import type { Site } from './sites'
import type { Barrier } from './spread'

export const FAULTS = {
  layer: 'pub:WHSE_MINERAL_TENURE.GEOL_FAULT_LINE',
  propertyName: 'GEOMETRY,FAULT_ID,FAULT_TYPE',
  sortBy: 'FAULT_ID',
} as const
export const UNITS = {
  layer: 'pub:WHSE_MINERAL_TENURE.GEOL_BEDROCK_UNIT_POLY_SVW',
  propertyName: 'GEOMETRY,STRATIGRAPHIC_NAME,ROCK_TYPE_DESCRIPTION,STRATIGRAPHIC_AGE_NAME',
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

/** Fault lines in the holes' own metres. */
export function barriersOf(features: readonly Feature[], frame: Frame): Barrier[] {
  const lines = features.flatMap(({ geometry }): Line[] =>
    geometry?.type === 'LineString'
      ? [geometry.coordinates as Line]
      : geometry?.type === 'MultiLineString'
        ? (geometry.coordinates as Line[])
        : [],
  )
  return lines.flatMap((line) =>
    line.slice(1).map(([lon, lat], index): Barrier => {
      const [fromLon, fromLat] = line[index]
      return [eastOf(frame, fromLon), southOf(frame, fromLat), eastOf(frame, lon), southOf(frame, lat)]
    }),
  )
}

export interface MappedUnit {
  name: string
  rock: string
  age: string
}

/** The mapped unit at a place. */
export function unitAt(features: readonly Feature[], { lon, lat }: Pick<Site, 'lon' | 'lat'>): MappedUnit | null {
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  const found = features.find(({ geometry }) => {
    const parts =
      geometry?.type === 'Polygon'
        ? [geometry.coordinates as Line[]]
        : geometry?.type === 'MultiPolygon'
          ? (geometry.coordinates as Line[][])
          : []
    return pointInPolygons(lon, lat, parts)
  })
  return found
    ? {
        name: text(found.properties?.STRATIGRAPHIC_NAME),
        rock: text(found.properties?.ROCK_TYPE_DESCRIPTION),
        age: text(found.properties?.STRATIGRAPHIC_AGE_NAME),
      }
    : null
}
