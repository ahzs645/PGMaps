// Heights along the lines of a trail network, from the elevation profile each
// trail carries in the package. A profile is spaced evenly over the whole
// trail, while a tile holds a clipped piece of it: find the whole line first
// (in a parent tile when it is cut here), then where each vertex lies along it.
import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import type { NetworkEdge, Point } from '../routeTools/lineNetwork'
import { elevationChange } from '../routeTools/profile'
import { tileTrailDetails } from './trailDetails'
import type { TaggedTrail, TileCell } from './trailLoop'
import type { LoopLine } from './trailLoopGraph'
import { trailTrace, type TrailTrace } from './trailTerrain'
import type { TrailTiles } from './trailTiles'

type Known = { trace: TrailTrace; profile: number[]; at: Map<string, number> }
/** Matching distances and heights along a directed stretch, from 0 to its length. */
export type EdgeHeights = { distances: number[]; elevations: number[] }
export type TrailHeights = (edge: NetworkEdge) => EdgeHeights | undefined

const parentSteps = 4
const maxBytes = 8 * 1024 * 1024
const key = (point: readonly number[]) => point[0].toFixed(7) + ',' + point[1].toFixed(7)

// The distance along the trace of every vertex of a piece of it. A trail can
// pass the same place twice, so follow the piece from each possible first
// position and keep the run that stays closest.
function follow(path: readonly Point[], { path: line, distances, total }: TrailTrace) {
  const dy = 40030174 / 360
  const dx = dy * Math.cos((path[0][1] * Math.PI) / 180)
  function nearest([lon, lat]: Point, from: number, to: number) {
    let best = { miss: Infinity, at: 0 }
    for (let i = 1; i < line.length; i++) {
      if (distances[i] < from || distances[i - 1] > to) continue
      const [x0, y0] = line[i - 1]
      const vx = (line[i][0] - x0) * dx,
        vy = (line[i][1] - y0) * dy
      const x = (lon - x0) * dx,
        y = (lat - y0) * dy
      const length2 = vx * vx + vy * vy
      const t = length2 ? Math.max(0, Math.min(1, (x * vx + y * vy) / length2)) : 0
      const miss = Math.hypot(x - t * vx, y - t * vy)
      if (miss < best.miss) best = { miss, at: distances[i - 1] + t * (distances[i] - distances[i - 1]) }
    }
    return best
  }
  const anywhere = nearest(path[0], 0, total)
  const starts = [anywhere.at]
  for (const [from, to] of [
    [0, anywhere.at - 60],
    [anywhere.at + 60, total],
  ]) {
    const other = to > from ? nearest(path[0], from, to) : undefined
    if (other && other.miss < anywhere.miss + 15) starts.push(other.at)
  }
  let best: { at: number[]; miss: number } | undefined
  for (const start of starts) {
    const at = [start]
    let miss = 0
    for (let i = 1; i < path.length; i++) {
      const step = Math.hypot((path[i][0] - path[i - 1][0]) * dx, (path[i][1] - path[i - 1][1]) * dy)
      const reach = 1.5 * step + 30
      const hit = nearest(path[i], at[i - 1] - reach, at[i - 1] + reach)
      at.push(hit.at)
      miss += hit.miss
    }
    if (!best || miss < best.miss) best = { at, miss }
  }
  // A parent tile is coarser, but a line this far off belongs to something else.
  return best && best.miss <= 40 * path.length ? best.at : undefined
}

export async function readTrailHeights(
  tiles: TrailTiles,
  z: number,
  cells: readonly TileCell[],
  lines: readonly LoopLine[],
  trails: ReadonlyMap<string, TaggedTrail>,
  signal: AbortSignal,
): Promise<TrailHeights> {
  const pieces = new Map<string, Point[][]>()
  for (const { tag, path } of lines) {
    if (!tag) continue
    const list = pieces.get(tag)
    if (list) list.push(path)
    else pieces.set(tag, [path])
  }
  type Wanted = { length: number; profile: number[]; loose?: TrailTrace }
  const wanted = new Map<string, Wanted>()
  const known = new Map<string, Known>()
  // A close match ends the search; a rougher one stays in hand for the end.
  function match(tag: string, want: Wanted, paths: Point[][]) {
    const { id, layer } = trails.get(tag)!
    const feature: GeoJSON.Feature = {
      type: 'Feature',
      id,
      properties: {},
      geometry: { type: 'MultiLineString', coordinates: paths },
    }
    const target = { id, layer, length: want.length }
    const trace = trailTrace(target, [feature])
    if (trace) {
      known.set(tag, { trace, profile: want.profile, at: new Map() })
      wanted.delete(tag)
    } else want.loose ??= trailTrace(target, [feature], 0.15)
  }
  for (const [tag, paths] of pieces) {
    const trail = trails.get(tag)
    const details = trail && tileTrailDetails(trail.details)
    if (!trail || !details?.profile || details.relative) continue
    const length = details.distance || trail.length
    if (!(length > 0)) continue
    const want = { length, profile: details.profile }
    wanted.set(tag, want)
    match(tag, want, paths)
  }
  let bytes = 0
  for (let step = 1; step <= parentSteps && wanted.size && z - step >= tiles.minZoom; step++) {
    const parents = new Map(cells.map(([x, y]) => [(x >> step) + ',' + (y >> step), [x >> step, y >> step]]))
    const layers = new Set([...wanted.keys()].map((tag) => trails.get(tag)!.layer))
    for (const [x, y] of parents.values()) {
      const tile = await tiles.archive.getZxy(z - step, x, y, signal)
      if (signal.aborted) throw Error('Cancelled')
      if (!tile?.data.byteLength) continue
      // Heights are an extra. Past this budget the remaining trails go without.
      if ((bytes += tile.data.byteLength) > maxBytes) break
      const decoded = new VectorTile(new Pbf(new Uint8Array(tile.data)))
      for (const layer of layers) {
        const features = decoded.layers[layer]
        for (let i = 0; i < (features?.length ?? 0); i++) {
          const feature = features.feature(i)
          const tag = layer + ':' + feature.id
          const want = wanted.get(tag)
          if (!want || feature.type !== 2) continue
          const { geometry } = feature.toGeoJSON(x, y, z - step)
          if (geometry.type === 'LineString') match(tag, want, [geometry.coordinates as Point[]])
          else if (geometry.type === 'MultiLineString') match(tag, want, geometry.coordinates as Point[][])
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }
  for (const [tag, { loose, profile }] of wanted) if (loose) known.set(tag, { trace: loose, profile, at: new Map() })
  for (const [tag, { trace, at }] of known) {
    for (const path of pieces.get(tag)!) {
      const along = path === trace.path ? trace.distances : follow(path, trace)
      along?.forEach((metres, i) => {
        const id = key(path[i])
        if (!at.has(id)) at.set(id, metres)
      })
    }
  }

  const cache = new Map<NetworkEdge, EdgeHeights | undefined>()
  return (edge) => {
    if (!cache.has(edge)) cache.set(edge, edgeHeights(edge, edge.tag ? known.get(edge.tag) : undefined))
    return cache.get(edge)
  }
}

function edgeHeights(edge: NetworkEdge, trail: Known | undefined): EdgeHeights | undefined {
  if (!trail) return
  const { trace, profile, at } = trail
  const gap = trace.total / (profile.length - 1)
  const height = (metres: number) => {
    const i = Math.min(profile.length - 2, Math.max(0, Math.floor(metres / gap)))
    const t = Math.max(0, Math.min(1, metres / gap - i))
    return profile[i] + (profile[i + 1] - profile[i]) * t
  }
  const distances: number[] = []
  const elevations: number[] = []
  let along = 0
  let prior: { along: number; metres: number } | undefined
  edge.path.forEach((vertex, i) => {
    if (i) along += Math.hypot(vertex.x - edge.path[i - 1].x, vertex.y - edge.path[i - 1].y)
    // An end moved onto another trail has no place of its own on this one.
    const metres = at.get(key(vertex.point))
    if (metres == null) return
    if (prior) {
      // Keep the profile's own samples: a straight can hold several between two vertices.
      const run = along - prior.along,
        rise = metres - prior.metres
      if (Math.abs(rise) <= run * 1.5 + 30) {
        const up = rise > 0
        const last = up ? Math.ceil(metres / gap) - 1 : Math.floor(metres / gap) + 1
        for (
          let k = up ? Math.floor(prior.metres / gap) + 1 : Math.ceil(prior.metres / gap) - 1;
          up ? k <= last : k >= last;
          k += up ? 1 : -1
        ) {
          distances.push(prior.along + (run * (k * gap - prior.metres)) / rise)
          elevations.push(height(k * gap))
        }
      }
    } else {
      distances.push(along)
      elevations.push(height(metres))
    }
    prior = { along, metres }
  })
  if (!prior || prior.along <= distances[0]) return
  // Bends between samples hold no height of their own, and counting climb in
  // many tiny steps would lose some of it. Only the far end is added.
  distances.push(prior.along)
  elevations.push(height(prior.metres))
  return { distances, elevations }
}

/** Metres climbed over a whole directed stretch, for weighing one way against another. */
export function edgeClimb(heights: EdgeHeights | undefined) {
  if (!heights) return 0
  const { distances, elevations } = heights
  return Math.max(elevationChange(distances, elevations).gainMetres, elevations.at(-1)! - elevations[0], 0)
}
