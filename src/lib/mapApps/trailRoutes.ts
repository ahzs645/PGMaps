// Ways to walk from one place to another along the package's mapped trails.
// Never leaves them: an unconnected destination is reported, not joined up.
import { profileTravelTime } from '@pgmaps/geo-toolkit/calculations/travel-time'
import { alternativeRoutes, joiningSnaps } from '../routeTools/alternatives'
import { forksAlong, type RouteFork } from '../routeTools/forks'
import { segmentMetres } from '../routeTools/geometry'
import { buildSnapNetwork, type NetworkRoute } from '../routeTools/snapping'
import { edgeClimb, readTrailHeights, type TrailHeights } from './trailHeights'
import { trailLineReader, walkableLayers, type TileCell } from './trailLoop'
import { metresPerMinute, reach, tooDense, type Point } from './trailLoopGraph'
import type { TrailTiles } from './trailTiles'

export type TrailRoute = {
  path: Point[]
  metres: number
  minutes: number
  /** Metres up and down; absent when too much of the way has no heights in the package. */
  climb?: number
  descent?: number
  /** From the chosen places to where the route joins and leaves the trails. */
  startDistance: number
  endDistance: number
  names: string[]
}
export type TrailRouteSearch = { routes: TrailRoute[]; forks(path: readonly Point[]): RouteFork[] }

export const maxDirectMetres = 25000
/** Share of a route that must have heights before its climb is shown. */
const knownShare = 0.9
const minMargin = 1500
const maxMargin = 6000
// A shortest path walks each stretch once, unlike the loop search, so a dense
// resort's tiles fit here where a loop would run out of time.
const maxVertices = 160000

function cellsAround(from: Point, to: Point, z: number, direct: number) {
  const size = 2 ** z
  const place = ([lon, lat]: Point) => {
    const rad = (lat * Math.PI) / 180
    return [(lon / 360 + 0.5) * size, ((1 - Math.asinh(Math.tan(rad)) / Math.PI) * size) / 2] as const
  }
  const a = place(from),
    b = place(to)
  const width = (40030174 * Math.cos((((from[1] + to[1]) / 2) * Math.PI) / 180)) / size
  const margin = Math.max(minMargin, Math.min(maxMargin, direct / 2)) / width
  const near: TileCell[] = [],
    outer: TileCell[] = []
  const close = 500 / width
  const span = (i: 0 | 1, extra: number) => [Math.min(a[i], b[i]) - extra, Math.max(a[i], b[i]) + extra] as const
  const [w, e] = span(0, margin),
    [n, s] = span(1, margin)
  const [cw, ce] = span(0, close),
    [cn, cs] = span(1, close)
  for (let x = Math.max(0, Math.floor(w)); x <= Math.min(size - 1, Math.floor(e)); x++)
    for (let y = Math.max(0, Math.floor(n)); y <= Math.min(size - 1, Math.floor(s)); y++)
      (x + 1 > cw && x <= ce && y + 1 > cn && y <= cs ? near : outer).push([x, y])
  return { near, outer }
}

export async function findTrailRoutes(
  tiles: TrailTiles,
  layers: readonly string[],
  from: Point,
  to: Point,
  signal: AbortSignal,
): Promise<TrailRouteSearch> {
  for (const [lon, lat] of [from, to])
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 85)
      throw Error('Choose a start and a destination on the map.')
  const direct = segmentMetres(from, to)
  if (direct > maxDirectMetres) throw Error('Choose a destination within 25 km of the start.')
  const ids = walkableLayers(layers)
  const z = Math.max(tiles.minZoom, Math.min(tiles.maxZoom, 13))
  const { near, outer } = cellsAround(from, to, z, direct)
  const { lines, trails, load } = trailLineReader(tiles, ids, z, signal, maxVertices)
  const tooManyTrails = 'This area has too many trails. Choose places closer together or show fewer layers.'
  const build = () => {
    try {
      return buildSnapNetwork(lines)
    } catch (error) {
      throw error instanceof Error && error.message === tooDense ? Error(tooManyTrails) : error
    }
  }
  let network
  let cells = near
  try {
    await load(near)
  } catch (error) {
    throw error instanceof Error && error.message === tooDense ? Error(tooManyTrails) : error
  }
  // The outer ring only adds detours. Without room for it the direct ways remain.
  const local = lines.length
  try {
    await load(outer)
    network = buildSnapNetwork(lines)
    cells = [...near, ...outer]
  } catch (error) {
    if (!(error instanceof Error) || error.message !== tooDense) throw error
    lines.length = local
    network = build()
  }
  const joins = joiningSnaps(network, from, to, reach)
  if (!joins.length) {
    const close = (point: Point) => joiningSnaps(network, point, point, reach).length > 0
    if (!close(from)) throw Error('No mapped hiking trail within 250 m of the start. Choose a start closer to a trail.')
    if (!close(to))
      throw Error('No mapped hiking trail within 250 m of the destination. Choose a place closer to a trail.')
    throw Error(notConnected)
  }
  const heights = await readTrailHeights(tiles, z, cells, lines, trails, signal)
  for (const { from: start, to: end } of joins) {
    const found = alternativeRoutes(network, start, end, { climbOf: (edge) => edgeClimb(heights(edge)) })
    if (!found.length) continue
    const { geometry } = network.network
    return {
      routes: found.map((route) => describe(route, heights, start.metres, end.metres)),
      forks: (path) => forksAlong(geometry, path),
    }
  }
  throw Error(notConnected)
}

const notConnected = 'The mapped trails do not connect these two places. Try another start or destination.'

// Two trails can disagree by a few metres where they meet. Carry the climb over
// each join instead of counting the step between their profiles as a hill.
function describe(route: NetworkRoute, heights: TrailHeights, startDistance: number, endDistance: number): TrailRoute {
  const points: { distanceMeters: number; elevationMeters: number }[] = []
  let walked = 0,
    known = 0,
    level = 0
  for (const { edge, from, to } of route.steps) {
    const series = to > from ? heights(edge) : undefined
    if (series) {
      const { distances, elevations } = series
      const at = (metres: number) => {
        let i = 1
        while (i < distances.length - 1 && distances[i] < metres) i++
        const t = (metres - distances[i - 1]) / (distances[i] - distances[i - 1] || 1)
        return elevations[i - 1] + (elevations[i] - elevations[i - 1]) * Math.max(0, Math.min(1, t))
      }
      const shift = points.length ? level - at(from) : 0
      const add = (metres: number, z: number) => {
        level = z + shift
        points.push({ distanceMeters: walked + metres - from, elevationMeters: level })
      }
      add(from, at(from))
      distances.forEach((d, i) => {
        if (d > from && d < to) add(d, elevations[i])
      })
      add(to, at(to))
      known += to - from
    }
    walked += to - from
  }
  const base = { path: route.path, metres: route.metres, startDistance, endDistance, names: route.names }
  if (!(known >= route.metres * knownShare)) return { ...base, minutes: Math.round(route.metres / metresPerMinute) }
  const time = profileTravelTime(points, 'hike', { elevationNoiseMeters: 3 })
  // Stretches without heights still take time at the flat rate.
  const flat = Math.max(0, route.metres - time.distanceMeters) / metresPerMinute
  return {
    ...base,
    minutes: Math.round(time.hours * 60 + flat),
    climb: Math.round(time.ascentMeters),
    descent: Math.round(time.descentMeters),
  }
}

export const routeSorts = [
  { value: 'distance', label: 'Shortest' },
  { value: 'climb', label: 'Least climb' },
  { value: 'time', label: 'Fastest' },
] as const
export type RouteSort = (typeof routeSorts)[number]['value']

/** The same options in the chosen order; a route with unknown climb goes last by climb. */
export function sortRoutes<T extends TrailRoute>(routes: readonly T[], sort: RouteSort) {
  const value = (route: TrailRoute) =>
    sort === 'climb' ? (route.climb ?? Infinity) : sort === 'time' ? route.minutes : route.metres
  return [...routes].sort((a, b) => {
    const x = value(a),
      y = value(b)
    return x === y ? a.metres - b.metres : x - y
  })
}
