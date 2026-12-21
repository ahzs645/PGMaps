/**
 * The shapes a focused area is drawn with: its outline read from a GeoJSON answer, the world outside
 * it, and each acquisition year's colour as the tiles are painted. No DOM and no network.
 */
import type { Feature, FeatureCollection, Polygon, Position } from 'geojson'

import { YEAR_STOPS } from '@/lib/lidar/bcLidarIndex'
import type { AreaShape } from '@/lib/lidar/lidarBcArea'

/** A year's colour as `yearColorExpression` draws it: linear between the stops, held past the ends. */
export function yearColour(year: number): string {
  const stops = YEAR_STOPS
  if (year <= stops[0][0]) return stops[0][1]
  for (let i = 1; i < stops.length; i++) {
    const [y1, c1] = stops[i]
    if (year > y1) continue
    const [y0, c0] = stops[i - 1]
    const t = (year - y0) / (y1 - y0)
    const channel = (c: string, at: number) => parseInt(c.slice(at, at + 2), 16)
    return `#${[1, 3, 5]
      .map((at) =>
        Math.round(channel(c0, at) + (channel(c1, at) - channel(c0, at)) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`
  }
  return stops[stops.length - 1][1]
}

/** The whole world less the area's outer rings: what is dimmed round a focused area. */
export function outsideMask(shape: AreaShape): Feature<Polygon> {
  const outers: Position[][] = shape.type === 'Polygon' ? [shape.coordinates[0]] : shape.coordinates.map((p) => p[0])
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-180, -85],
          [180, -85],
          [180, 85],
          [-180, 85],
          [-180, -85],
        ],
        ...outers,
      ],
    },
  }
}

/** Every polygon of a GeoJSON answer as one shape, or null when it holds none. */
export function outlineShape(collection: FeatureCollection): AreaShape | null {
  const polygons: Position[][][] = []
  for (const feature of collection.features ?? []) {
    const g = feature.geometry
    if (g?.type === 'Polygon') polygons.push(g.coordinates)
    else if (g?.type === 'MultiPolygon') polygons.push(...g.coordinates)
  }
  if (polygons.length === 0) return null
  return polygons.length === 1
    ? { type: 'Polygon', coordinates: polygons[0] }
    : { type: 'MultiPolygon', coordinates: polygons }
}

/** A listed point cloud: its acquisition year and the index's stated points per square metre. */
export interface ListedCloud {
  year: number
  density: number | null
}

/** Ground of a focused area that the same flights and the same listed point clouds cover. */
export interface GroundPiece {
  shape: AreaShape
  /** Share of the area, as a percentage. */
  pct: number
  /** Years of the footprints over it, oldest first. */
  flights: number[]
  /** Oldest first. */
  listed: ListedCloud[]
}

export interface FocusGround {
  pieces: GroundPiece[]
  /** Flown, with nothing listed, and the years it was flown. */
  flownPct: number
  flownYears: number[]
  /** No tile and no footprint. */
  unflownPct: number
  /** Under a listed tile, but flown again since with nothing listed from that flight. */
  againPct: number
  againYears: number[]
  /** Share of the area by its newest flight, oldest first, and how much of that flight is not listed. */
  byFlight: { year: number; pct: number; unlistedPct: number }[]
}

const last = (years: readonly number[]) => (years.length ? Math.max(...years) : null)
const listedYears = (piece: GroundPiece) => piece.listed.map((cloud) => cloud.year)
/** A listed tile was flown, whether or not its footprint quite reaches its edge. */
const flownYears = (piece: GroundPiece) => [...new Set([...piece.flights, ...listedYears(piece)])].sort((a, b) => a - b)
const newestFlight = (piece: GroundPiece) => last(flownYears(piece))
const newestListed = (piece: GroundPiece) => last(listedYears(piece))

/** Flown, and nothing listed from the newest flight or after it. */
function flightUnlisted(piece: GroundPiece) {
  const flight = newestFlight(piece)
  return flight !== null && flight > (newestListed(piece) ?? -Infinity)
}

/** A share this small prints as 0.0%. */
const SHOWN_PCT = 0.05

export function describeGround(pieces: GroundPiece[]): FocusGround {
  const sum = (list: readonly GroundPiece[]) => list.reduce((total, piece) => total + piece.pct, 0)
  /** Years covering a share that prints as more than nothing. */
  const yearsOf = (list: readonly GroundPiece[], years: (piece: GroundPiece) => number[]) =>
    [...new Set(list.flatMap(years))]
      .filter((year) => sum(list.filter((piece) => years(piece).includes(year))) >= SHOWN_PCT)
      .sort((a, b) => a - b)
  const flown = pieces.filter((p) => !p.listed.length && p.flights.length)
  const again = pieces.filter((p) => p.listed.length && flightUnlisted(p))
  const flights = [...new Set(pieces.flatMap((p) => newestFlight(p) ?? []))].sort((a, b) => a - b)
  return {
    pieces,
    flownPct: sum(flown),
    flownYears: yearsOf(flown, (p) => p.flights),
    unflownPct: sum(pieces.filter((p) => !p.listed.length && !p.flights.length)),
    againPct: sum(again),
    againYears: yearsOf(again, (p) => p.flights.filter((year) => year > newestListed(p)!)),
    byFlight: flights
      .map((year) => {
        const own = pieces.filter((p) => newestFlight(p) === year)
        return { year, pct: sum(own), unlistedPct: sum(own.filter(flightUnlisted)) }
      })
      .filter(({ pct }) => pct >= SHOWN_PCT),
  }
}

/** What the map's layers filter and colour the pieces by, and what the hover card prints. */
export function groundCollection({ pieces }: FocusGround): FeatureCollection<AreaShape> {
  return {
    type: 'FeatureCollection',
    features: pieces.map((piece, id) => ({
      type: 'Feature',
      geometry: piece.shape,
      properties: {
        id: String(id),
        state: piece.listed.length ? 'listed' : piece.flights.length ? 'flown' : 'none',
        flight: newestFlight(piece),
        unlisted: flightUnlisted(piece),
      },
    })),
  }
}

/** The hover card's rows for a piece. */
export function pieceRows(piece: GroundPiece): [string, string][] {
  const flown = flownYears(piece)
  const listed = [...new Set(listedYears(piece))]
  const densities = [...new Set(piece.listed.map((cloud) => cloud.density))].filter((d): d is number => d !== null)
  const missing = flown.filter((year) => !listed.includes(year))
  return [
    ['Flown', flown.length ? flown.join(', ') : 'No flight listed'],
    ['Point cloud listed', listed.length ? listed.join(', ') : 'None'],
    ...(listed.length && missing.length ? [['Flown, not listed', missing.join(', ')] as [string, string]] : []),
    ...(densities.length ? [['Listed density', `${densities.join(', ')} points/m²`] as [string, string]] : []),
  ]
}

/** Stated density classes, as `density_class` in the published figures: from `from` up to the next. */
export const DENSITY_CLASSES: readonly { label: string; from: number; colour: string }[] = [
  { label: 'Under 8', from: 0, colour: '#f0abfc' },
  { label: '8', from: 8, colour: '#a78bfa' },
  { label: '9–16', from: 9, colour: '#7c3aed' },
  { label: '17 or more', from: 17, colour: '#4c1d95' },
]
export const NO_DENSITY_COLOUR = '#94a3b8'

/** MapLibre's colour for a tile by its stated density. */
export const densityColourExpression = [
  'case',
  ['!=', ['typeof', ['get', 'density']], 'number'],
  NO_DENSITY_COLOUR,
  [
    'step',
    ['to-number', ['get', 'density']],
    DENSITY_CLASSES[0].colour,
    ...DENSITY_CLASSES.slice(1).flatMap(({ from, colour }) => [from, colour]),
  ],
] as unknown as string

/** The classes the tiles drawn fall in, and whether any states no density. */
export function densitiesOf(tiles: FeatureCollection) {
  const stated = tiles.features.map((tile) => tile.properties?.density as unknown)
  const at = (density: number) => DENSITY_CLASSES.filter(({ from }) => density >= from).length - 1
  const classes = new Set(stated.filter((d): d is number => typeof d === 'number').map(at))
  return {
    classes: DENSITY_CLASSES.filter((_, i) => classes.has(i)),
    unstated: stated.some((d) => typeof d !== 'number'),
  }
}
