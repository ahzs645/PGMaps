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

/** The ground's height in metres from an elevation map, or null where it has none. */
export type HeightAt = (longitude: number, latitude: number) => number | null

/** Where a report's own metres are measured from. */
export interface Frame {
  longitude: number
  latitude: number
  /** The recorded elevation drawn at height 0. */
  level: number
  /** Metres to add to the elevation map: what its ground is out from the recorded elevations. */
  shift: number
}

/**
 * The middle of a report's holes. Two sources never agree on a height, so the elevation map is moved to
 * meet the holes in the middle; the recorded elevations are kept as they are.
 */
export function frameOf(sites: readonly Site[], groundAt: HeightAt | null): Frame {
  const mean = (of: (site: Site) => number) => sites.reduce((sum, site) => sum + of(site), 0) / sites.length
  const middle = (numbers: number[]) => middleOf(numbers.sort((a, b) => a - b))
  const recorded = sites.flatMap(({ elevation }) => elevation ?? [])
  const ground = sites.map(({ lon, lat }) => groundAt?.(lon, lat) ?? null)
  const apart = sites.flatMap(({ elevation, underground }, index) =>
    elevation === null || underground || ground[index] === null ? [] : [elevation - ground[index]],
  )
  return {
    latitude: mean((site) => site.lat),
    longitude: mean((site) => site.lon),
    level: middle(recorded.length ? recorded : ground.flatMap((height) => height ?? [])),
    shift: middle(apart),
  }
}

export const eastOf = ({ longitude, latitude }: Frame, lon: number) =>
  (lon - longitude) * METRES_PER_DEGREE * Math.cos(latitude * RADIANS)
export const southOf = ({ latitude }: Frame, lat: number) => -(lat - latitude) * METRES_PER_DEGREE

/**
 * Holes as straight lines from their start direction: the database has no downhole surveys. One with no
 * elevation starts on the ground where `groundAt` knows it, else level with the others. With `onGround`
 * every hole from the surface does: the recorded elevations then count only through the frame, and `site` keeps them.
 */
export function placeHoles(
  holes: readonly (HoleData & { site: Site })[],
  groundAt: HeightAt | null = null,
  onGround = false,
): PlacedHole[] {
  const frame = frameOf(
    holes.map(({ site }) => site),
    groundAt,
  )
  const { level, shift } = frame
  const heightOf = ({ lon, lat, underground, elevation }: Site) => {
    if (elevation !== null && !onGround) return elevation
    const height = underground ? null : (groundAt?.(lon, lat) ?? null)
    return height === null ? (elevation ?? level) : height + shift
  }
  return holes.map(({ site, log, assays }) => {
    const azimuth = (site.azimuth ?? 0) * RADIANS
    const dip = (site.dip ?? STRAIGHT_DOWN) * RADIANS
    return {
      site,
      log,
      assays,
      top: [eastOf(frame, site.lon), heightOf(site) - level, southOf(frame, site.lat)],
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

/** A hole as drawn when heights are stretched: its places and length are the picture's, not the ground's. */
export interface DrawnHole extends PlacedHole {
  /** Drawn metres for one metre along the hole. */
  perMetre: number
}

/** A hole with every height `times` as great. */
export function stretched(hole: PlacedHole, times: number): DrawnHole {
  const [east, up, south] = hole.direction
  const perMetre = Math.hypot(east, up * times, south)
  return {
    ...hole,
    top: [hole.top[0], hole.top[1] * times, hole.top[2]],
    direction: [east / perMetre, (up * times) / perMetre, south / perMetre],
    length: hole.length * perMetre,
    perMetre,
  }
}

/** Further than this many of its own lengths, and a hole is too short to see beside its neighbours. */
const FAR_LENGTHS = 6

/** The chosen hole and its neighbours: a report can hold a hole kilometres from the rest. */
export function neighbours(holes: readonly PlacedHole[], id: string): PlacedHole[] {
  const home = holes.find(({ site }) => site.id === id) ?? holes[0]
  const away = ({ top }: PlacedHole) => Math.hypot(...minus(top, home.top))
  const distances = holes.map(away).sort((a, b) => a - b)
  const most = distances[Math.floor(distances.length * 0.6)]
  const reach = Math.max(home.length * 1.1, Math.min(most, home.length * FAR_LENGTHS))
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

/** A transverse section crosses the mark, or the middle of the selected hole when no depth is marked. */
export function crossSection(hole: PlacedHole, width: number, depth?: number): Slice {
  const along = sliceThrough(hole, width)
  return {
    ...along,
    bearing: (along.bearing + 90) % 180,
    through: pointAt(hole, depth ?? hole.length / 2),
  }
}

/**
 * The hole and depth a press points at. A press on a hole's bar takes the nearest bar to the eye;
 * one that misses them all takes the closest hole within `slack` radians. Only what a slice shows
 * can be chosen.
 */
export function pickHole<Hole extends PlacedHole>(
  eye: Point,
  /** Unit vector from the eye through the press. */
  ray: Point,
  holes: readonly Hole[],
  slice: Slice | null,
  slack: number,
  radiusOf: (hole: Hole, depth: number) => number,
  /** Parallel rays have a fixed scale at every depth. */
  parallelDistance?: number,
): { hole: Hole; depth: number } | null {
  let best: { hole: Hole; depth: number; miss: number; distance: number } | null = null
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
    const miss = Math.max(0, apart - radiusOf(hole, depth)) / (parallelDistance ?? distance)
    if (miss > slack) continue
    if (!best || miss < best.miss || (miss === best.miss && distance < best.distance))
      best = { hole, depth, miss, distance }
  }
  return best && { hole: best.hole, depth: best.depth }
}
