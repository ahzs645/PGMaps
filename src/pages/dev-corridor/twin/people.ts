/**
 * Who is near a gas pipeline if it breaks: how far the harm could reach, and how many buildings and people are inside.
 * `scripts/corridor/people.py` counts them every 100 m of each line; the sums here put the counts together.
 */
import clipping, { type Polygon } from 'polygon-clipping'
import {
  bearingTo,
  lineBetween,
  lineLength,
  pointOnBearing,
  stationAlong,
} from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import type { Point } from './model'

const KPA_PER_PSI = 6.894757
const MM_PER_INCH = 25.4
const METRES_PER_FOOT = 0.3048

/**
 * Metres from a break in a natural gas pipe within which it could have a serious effect on people and property: the US
 * potential impact radius, r = 0.69 √(p d²) with feet, psi and inches (49 CFR 192.903). The 0.69 is for natural gas
 * alone, so this must not be used for an oil line.
 */
export const impactRadius = (kpa: number, mm: number) =>
  0.69 * Math.sqrt((kpa / KPA_PER_PSI) * (mm / MM_PER_INCH) ** 2) * METRES_PER_FOOT

/** At one place on a line: the buildings and people in its circle, and those that were not in the circle before it. */
export type PeopleRow = [
  buildings: number,
  newBuildings: number,
  byHome: number,
  newByHome: number,
  byArea: number,
  newByArea: number,
]
export interface PeopleLine {
  diameterMm: number
  /** The most the pipe was approved to run at, and what it ran at when it last broke. */
  maxKpa: number
  ranKpa: number
  radiusM: number
  /** The line's length where the counts were made, metres. */
  lengthM: number
  rows: PeopleRow[]
  /** Places where many people gather or are slow to leave: what each is, and the first and last row that reach it. */
  crowds: [kind: string, from: number, to: number][]
  /** Census blocks within 2 km that could be checked, and how many have fewer mapped buildings than homes. */
  blocks: number
  short: number
}
export interface People {
  census: number
  mapped: string
  step: number
  lines: Record<string, PeopleLine>
  /** Rings round the break on record. */
  rupture: { id: string; rings: [metres: number, buildings: number, byHome: number, byArea: number][] }
}

export interface Count {
  buildings: number
  /** The least and the most, from two ways of spreading the census over the ground. */
  people: [low: number, high: number]
  /** What kinds of crowded place are inside. */
  crowds: string[]
}
const range = (a: number, b: number): Count['people'] => [Math.min(a, b), Math.max(a, b)]

/** Everyone within the radius of a stretch, or of one place where both ends are the same. Metres along the line. */
export function countBetween(data: PeopleLine, length: number, from: number, to = from): Count {
  // The page and the script measure the line in slightly different ways, so a place is found by its share of the way.
  const row = (along: number) =>
    Math.min(data.rows.length - 1, Math.max(0, Math.round(((along / length) * data.lengthM) / 100)))
  const [first, last] = [row(Math.min(from, to)), row(Math.max(from, to))]
  let [buildings, , homes, , area] = data.rows[first]
  for (const next of data.rows.slice(first + 1, last + 1)) {
    buildings += next[1]
    homes += next[3]
    area += next[5]
  }
  return {
    buildings,
    people: range(homes, area),
    crowds: data.crowds.filter(([, a, b]) => a <= last && b >= first).map(([kind]) => kind),
  }
}

export interface Kilometre extends Count {
  from: number
  to: number
}
/** The counts for each kilometre of a line. The last one takes in what is left over, up to 200 m. */
export function byKilometre(data: PeopleLine, length: number): Kilometre[] {
  const count = Math.max(1, Math.ceil(length / 1000 - 0.2))
  return Array.from({ length: count }, (_, i) => {
    const [from, to] = [i * 1000, i === count - 1 ? length : (i + 1) * 1000]
    return { from, to, ...countBetween(data, length, from, to) }
  })
}

/** The kilometre with the most mapped buildings near it; null where there are none at all. */
export function busiest(kilometres: readonly Kilometre[]): Kilometre | null {
  const most = kilometres.reduce((a, b) => (b.buildings > a.buildings ? b : a))
  return most.buildings ? most : null
}

/** No finer than the estimate is: whole people under ten, then tens. */
const rough = (value: number) => (value < 10 ? value : Math.round(value / 10) * 10)
export function peopleWords([low, high]: Count['people']): string {
  if (high < 0.05) return 'None'
  const [a, b] = [rough(Math.round(low)), rough(Math.ceil(high))]
  return a === b ? `About ${b}` : `${a} to ${b}`
}
export const roughMetres = (metres: number) => Math.round(metres / 10) * 10
export const buildingWords = (count: number) =>
  count === 0 ? 'No mapped buildings' : `${count} mapped building${count === 1 ? '' : 's'}`

/** The ground within some metres of a stretch of a route, as polygons: a capsule round each piece, joined. */
export function groundWithin(route: readonly Point[], from: number, to: number, metres: number): Polygon[] {
  const arc = (centre: Point, start: number) =>
    Array.from({ length: 13 }, (_, i) => pointOnBearing(centre, start + i * 15, metres) as Point)
  const end = lineLength(route)
  const path = to - from < 1 ? [stationAlong(route, Math.min(end, from)).point] : lineBetween(route, from, to)
  const pieces = path.length > 1 ? path.slice(1).map((b, i) => [path[i], b]) : [[path[0], path[0]]]
  const shapes = pieces.map(([a, b]): Polygon => {
    const way = a === b ? 0 : bearingTo(a as Point, b as Point)
    const ring = [...arc(b as Point, way - 90), ...arc(a as Point, way + 90)]
    return [[...ring, ring[0]]]
  })
  return shapes.length > 1 ? clipping.union(shapes[0], ...shapes.slice(1)) : shapes
}
