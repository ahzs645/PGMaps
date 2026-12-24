import type { HoleData, Site } from './sites'

/**
 * Where a report's holes are underground, and which parts a slice shows. Free of DOM access and of
 * three.js. A point is metres east, up and south of the report's middle, as three.js draws them.
 */
export type Point = readonly [east: number, up: number, south: number]

export interface PlacedHole extends HoleData {
  site: Site
  top: Point
  /** Unit vector down the hole. */
  direction: Point
  /** Metres, to the deepest entry when that is past the recorded length. */
  length: number
}

/** A vertical slab of ground. */
export interface Slice {
  /** The compass bearing the slab runs along, 0 to 179 degrees. */
  bearing: number
  /** Metres the slab's middle lies to the right of `through`, facing along the bearing. */
  offset: number
  width: number
  through: Point
}

const RADIANS = Math.PI / 180
const METRES_PER_DEGREE = 111_320
/** A hole with no direction given is drawn straight down. */
const STRAIGHT_DOWN = -90

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const middleOf = (sorted: readonly number[]) => sorted[sorted.length >> 1] ?? 0

/** Holes as straight lines from their start direction: the database has no downhole surveys. */
export function placeHoles(holes: readonly (HoleData & { site: Site })[]): PlacedHole[] {
  const mean = (of: (site: Site) => number) => holes.reduce((sum, { site }) => sum + of(site), 0) / holes.length
  const latitude = mean((site) => site.lat)
  const longitude = mean((site) => site.lon)
  const elevations = holes.flatMap(({ site }) => (site.elevation === null ? [] : [site.elevation]))
  const level = middleOf(elevations.sort((a, b) => a - b))
  return holes.map(({ site, log, assays }) => {
    const azimuth = (site.azimuth ?? 0) * RADIANS
    const dip = (site.dip ?? STRAIGHT_DOWN) * RADIANS
    return {
      site,
      log,
      assays,
      top: [
        (site.lon - longitude) * METRES_PER_DEGREE * Math.cos(latitude * RADIANS),
        (site.elevation ?? level) - level,
        -(site.lat - latitude) * METRES_PER_DEGREE,
      ],
      direction: [Math.sin(azimuth) * Math.cos(dip), Math.sin(dip), -Math.cos(azimuth) * Math.cos(dip)],
      length: [...log, ...assays].reduce((deepest, { to }) => Math.max(deepest, to), Math.max(1, site.length ?? 0)),
    }
  })
}

export const pointAt = ({ top, direction }: Pick<PlacedHole, 'top' | 'direction'>, depth: number): Point => [
  top[0] + direction[0] * depth,
  top[1] + direction[1] * depth,
  top[2] + direction[2] * depth,
]

/** The chosen hole and its neighbours: a report can hold a hole kilometres from the rest. */
export function neighbours(holes: readonly PlacedHole[], id: string): PlacedHole[] {
  const home = holes.find(({ site }) => site.id === id) ?? holes[0]
  const away = ({ top }: PlacedHole) => Math.hypot(...minus(top, home.top))
  const distances = holes.map(away).sort((a, b) => a - b)
  const reach = Math.max(home.length * 1.1, distances[Math.floor(distances.length * 0.6)])
  return holes.filter((hole) => away(hole) <= reach)
}

/** The unit vector across a slice, to the right facing along its bearing. */
export const across = ({ bearing }: Pick<Slice, 'bearing'>): Point => [
  Math.cos(bearing * RADIANS),
  0,
  Math.sin(bearing * RADIANS),
]

/** Metres from the middle of the slab, positive to the right of its bearing. */
export const fromMiddle = (slice: Slice, point: Point) => dot(minus(point, slice.through), across(slice)) - slice.offset

/** The depths of a hole that lie in a slice, or null when it misses. */
export function depthsInSlice(slice: Slice, hole: PlacedHole): readonly [number, number] | null {
  const start = fromMiddle(slice, hole.top)
  const rate = dot(hole.direction, across(slice))
  const half = slice.width / 2
  if (Math.abs(rate) < 1e-9) return Math.abs(start) <= half ? [0, hole.length] : null
  const [enter, leave] = [(-half - start) / rate, (half - start) / rate].sort((a, b) => a - b)
  const from = Math.max(0, enter)
  const to = Math.min(hole.length, leave)
  return from <= to ? [from, to] : null
}

/** How far a slice can move each way and still touch one of these holes. */
export function offsetRange(slice: Slice, holes: readonly PlacedHole[]): [number, number] {
  const home = { ...slice, offset: 0 }
  const places = holes.flatMap((hole) => [fromMiddle(home, hole.top), fromMiddle(home, pointAt(hole, hole.length))])
  return [Math.floor(Math.min(0, ...places)), Math.ceil(Math.max(0, ...places))]
}

/** A slab along the hole itself, so the whole of it shows. A steep hole gives no direction: west to east. */
export function sliceThrough({ site, top }: PlacedHole, width: number): Slice {
  const steep = site.azimuth === null || Math.abs(site.dip ?? STRAIGHT_DOWN) > 85
  return { bearing: steep ? 90 : Math.round(site.azimuth!) % 180, offset: 0, width, through: top }
}

/**
 * The hole and depth a press points at. A press on a hole's bar takes the nearest bar to the eye;
 * one that misses them all takes the closest hole within `slack` radians. Only what a slice shows
 * can be chosen.
 */
export function pickHole(
  eye: Point,
  /** Unit vector from the eye through the press. */
  ray: Point,
  holes: readonly PlacedHole[],
  slice: Slice | null,
  slack: number,
  radiusOf: (hole: PlacedHole) => number,
): { hole: PlacedHole; depth: number } | null {
  let best: { hole: PlacedHole; depth: number; miss: number; distance: number } | null = null
  for (const hole of holes) {
    const shown = slice ? depthsInSlice(slice, hole) : ([0, hole.length] as const)
    if (!shown) continue
    const toTop = minus(hole.top, eye)
    const along = dot(ray, hole.direction)
    const slant = 1 - along * along
    const nearest = slant > 1e-9 ? (along * dot(ray, toTop) - dot(hole.direction, toTop)) / slant : shown[0]
    const depth = Math.min(shown[1], Math.max(shown[0], nearest))
    const point = minus(pointAt(hole, depth), eye)
    const distance = dot(point, ray)
    if (distance <= 0) continue
    const apart = Math.hypot(...minus(point, [ray[0] * distance, ray[1] * distance, ray[2] * distance]))
    const miss = Math.max(0, apart - radiusOf(hole)) / distance
    if (miss > slack) continue
    if (!best || miss < best.miss || (miss === best.miss && distance < best.distance))
      best = { hole, depth, miss, distance }
  }
  return best && { hole: best.hole, depth: best.depth }
}
