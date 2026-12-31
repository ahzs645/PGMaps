/**
 * The streets to keep for a trip: the ground round each stop, not the rectangle round all of them,
 * so a day trip far from the rest costs a few tiles. OpenFreeMap's streets cover the world and may
 * be downloaded by a person, up to 40 MB at a time (`src/lib/fieldNotes/streetTiles.ts`).
 * Pure: the web page and PGMaps Field both choose the area here.
 */
import type { MapBounds } from '../mapApps/places'
import { planTiles, type Detail } from '../fieldNotes/streetTiles'

export interface StreetsAround {
  bounds: MapBounds
  polygon: GeoJSON.MultiPolygon
  detail: Detail
  tiles: number
}

/** Seoul's street tiles average 200 KB (December 2026), so a dense city stays under the 40 MB. */
export const MAX_TRIP_TILES = 180

/** Metres kept round a stop, most first: the first that fits the tile limit is used. */
const CHOICES: ReadonlyArray<[Detail, number]> = [
  [14, 1200],
  [14, 600],
  [14, 250],
  [12, 3000],
  [12, 500],
]
const METRES_A_DEGREE = 111_320

function around(points: readonly (readonly [number, number])[], metres: number) {
  const boxes = points.map(([lng, lat]) => {
    const y = metres / METRES_A_DEGREE
    const x = y / Math.cos((lat * Math.PI) / 180)
    return [Math.max(-180, lng - x), Math.max(-85, lat - y), Math.min(180, lng + x), Math.min(85, lat + y)] as const
  })
  const bounds: MapBounds = [
    Math.min(...boxes.map((box) => box[0])),
    Math.min(...boxes.map((box) => box[1])),
    Math.max(...boxes.map((box) => box[2])),
    Math.max(...boxes.map((box) => box[3])),
  ]
  const polygon: GeoJSON.MultiPolygon = {
    type: 'MultiPolygon',
    coordinates: boxes.map(([west, south, east, north]) => [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ]),
  }
  return { bounds, polygon }
}

/** Most tiles for the overview: a country or two. */
const MAX_OVERVIEW_TILES = 48

/**
 * The country round the streets, zooms 4 to 7. Street detail starts at zoom 6, closer than a phone
 * needs to fit stops a few hundred kilometres apart. Null when the stops span too much for it.
 */
export function overviewAround([west, south, east, north]: MapBounds): { bounds: MapBounds; tiles: number } | null {
  const x = Math.max(1, (east - west) / 2)
  const y = Math.max(1, (north - south) / 2)
  const bounds: MapBounds = [
    Math.max(-180, west - x),
    Math.max(-85, south - y),
    Math.min(180, east + x),
    Math.min(85, north + y),
  ]
  const { count } = planTiles(bounds, 7)
  return count <= MAX_OVERVIEW_TILES ? { bounds, tiles: count } : null
}

/** Null when there is no place to keep streets for, or the places are too many or too far apart. */
export function streetsAround(points: readonly (readonly [number, number])[]): StreetsAround | null {
  if (!points.length) return null
  for (const [detail, metres] of CHOICES) {
    const area = around(points, metres)
    if (area.bounds[2] - area.bounds[0] > 180) return null
    const { count } = planTiles(area.bounds, detail, area.polygon)
    if (count <= MAX_TRIP_TILES) return { ...area, detail, tiles: count }
  }
  return null
}
