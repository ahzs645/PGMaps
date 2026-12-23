/**
 * How the ground lies on a block: where it is steep, and where a stream runs in a gully. A small stream
 * in a wide gully pushes the block's edge back to the top of the gully, however narrow its own reserve.
 *
 * A gully is looked for along each mapped stream, on lines drawn across it: from the lowest ground near
 * the stream, up each side to where the slope eases. The figures here are PGMaps' own, not a rule's.
 *
 * DOM- and network-free: heights are passed in.
 */
import { contours } from 'd3'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import type { Geometry } from 'jsts/org/locationtech/jts/geom'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import {
  area,
  intersection,
  linesNearFootprint,
  manyUnion,
  robust,
  SQ_M_PER_HA,
  toAlbers,
  toLngLat,
  type Shape,
} from '@/lib/geo/albersOverlay'
import { cellHa, makeGrid, slopes, type Grid } from '@/lib/forestry/openGround/grid'

/** Ground steeper than this, in percent, is drawn as steep. */
export const STEEP_PERCENT = 45
/** Steep patches smaller than this are left out. */
const LEAST_STEEP_HA = 0.1
/** Each side of a gully is at least this high, and rises at least this steeply on average, in percent. */
export const GULLY_WALL_M = 3
export const GULLY_WALL_PERCENT = 30
/** The side has ended where the ground eases below this, in percent. */
const EASES_PERCENT = 20
/** Ground looked at each side of a stream. Slopes that go on past it are a valley side, not a gully. */
const REACH_M = 90
/** Fewer lines in a row than this do not make a gully. */
const LEAST_RUN = 3

export interface Heights {
  /** Metres above sea level at a place in BC Albers, NaN where not known. */
  at: (x: number, y: number) => number
  /** How far apart the heights were measured. */
  cellM: number
  /** From aircraft LiDAR. Otherwise from the national terrain model, which narrow gullies do not show in. */
  lidar: boolean
}
export interface ReliefFacts {
  lidar: boolean
  steepHa: number
  steep?: Shape
  gullyHa: number
  /** Metres of stream inside the block that lie in a gully. */
  gullyM: number
  /** The deepest and the widest gully on the block, in metres. */
  deepestM: number
  widestM: number
  gullies?: Shape
}

interface Section {
  left: [number, number]
  right: [number, number]
  depth: number
  width: number
}
type Point = readonly [number, number]

/** The gully a line across a stream finds, or undefined where the ground is open. */
export function acrossStream([x, y]: Point, [ux, uy]: Point, { at, cellM, lidar }: Heights): Section | undefined {
  const step = lidar ? 2 : Math.max(5, cellM / 2)
  // The map's stream line can be this far from where the water runs.
  const drift = lidar ? 24 : 30
  const n = Math.floor(REACH_M / step)
  const h = Array.from({ length: 2 * n + 1 }, (_, i) => at(x - uy * (i - n) * step, y + ux * (i - n) * step))
  if (h.some(Number.isNaN)) return
  let low = n
  for (let i = n - Math.floor(drift / step); i <= n + Math.floor(drift / step); i++) if (h[i] < h[low]) low = i
  // Over a few cells, so a log or a stump does not end the side.
  const span = Math.max(1, Math.round((lidar ? 6 : cellM) / step))
  const floor = Math.round((lidar ? 12 : cellM) / step)
  const side = (way: 1 | -1) => {
    const rise = (i: number) => (100 * (h[i + way * span] - h[i])) / (span * step)
    const inside = (i: number) => i + way * span >= 0 && i + way * span < h.length
    let i = low
    // A gully can have a flat floor before its side starts.
    while (inside(i) && rise(i) < EASES_PERCENT && Math.abs(i - low) < floor) i += way
    const foot = i
    while (inside(i) && rise(i) >= EASES_PERCENT) i += way
    if (!inside(i)) return
    const high = h[i] - h[low]
    return high >= GULLY_WALL_M && (100 * (h[i] - h[foot])) / (Math.abs(i - foot) * step) >= GULLY_WALL_PERCENT
      ? { high, i }
      : undefined
  }
  const [a, b] = [side(-1), side(1)]
  if (!a || !b) return
  const place = (i: number): [number, number] => [x - uy * (i - n) * step, y + ux * (i - n) * step]
  return { left: place(a.i), right: place(b.i), depth: Math.min(a.high, b.high), width: (b.i - a.i) * step }
}

/** Points along a line, evenly spaced, each with the way the line runs there. */
function along(line: Point[], step: number): { at: Point; way: Point }[] {
  const lengths = [0]
  for (let i = 1; i < line.length; i++)
    lengths.push(lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]))
  const total = lengths.at(-1)!
  let k = 1
  const place = (d: number): Point => {
    const to = Math.min(total, Math.max(0, d))
    while (k < line.length - 1 && lengths[k] < to) k++
    while (k > 1 && lengths[k - 1] > to) k--
    const t = lengths[k] > lengths[k - 1] ? (to - lengths[k - 1]) / (lengths[k] - lengths[k - 1]) : 0
    return [line[k - 1][0] + t * (line[k][0] - line[k - 1][0]), line[k - 1][1] + t * (line[k][1] - line[k - 1][1])]
  }
  const out: { at: Point; way: Point }[] = []
  for (let d = 0; d <= total; d += step) {
    const [a, b] = [place(d - 20), place(d + 20)]
    const run = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (run > 0) out.push({ at: place(d), way: [(b[0] - a[0]) / run, (b[1] - a[1]) / run] })
  }
  return out
}

/** The outline of the marked cells, in degrees. */
function outlineOf({ x, y, cell, cols, rows }: Grid, marked: Uint8Array): Shape | undefined {
  const [shape] = contours().size([cols, rows]).thresholds([0.5])(Array.from(marked))
  if (!shape?.coordinates.length) return
  return {
    type: 'MultiPolygon',
    coordinates: shape.coordinates.map((polygon) =>
      polygon.map((ring) => ring.map(([px, py]) => albersToLngLat(x + px * cell, y + (rows - py) * cell))),
    ),
  }
}
/** Drops marked patches smaller than `least` cells. */
function withoutSpecks({ cols }: Grid, marked: Uint8Array, least: number) {
  const seen = new Uint8Array(marked.length)
  for (let start = 0; start < marked.length; start++) {
    if (!marked[start] || seen[start]) continue
    const patch = [start]
    seen[start] = 1
    for (let k = 0; k < patch.length; k++) {
      const i = patch[k]
      const c = i % cols
      for (const j of [c ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols])
        if (j >= 0 && j < marked.length && marked[j] && !seen[j]) {
          seen[j] = 1
          patch.push(j)
        }
    }
    if (patch.length < least) for (const i of patch) marked[i] = 0
  }
}

export function measureRelief(block: Shape, streams: GeoJSON.Position[][], heights: Heights): ReliefFacts {
  const own = toAlbers(block)
  const { lidar, cellM } = heights
  // Slope over a few metres is what a machine meets. One metre cells pick up every stump.
  const grid = makeGrid([block], lidar ? 5 : Math.max(10, Math.round(cellM)), 40)
  const near = lidar ? [-1.5, 0, 1.5] : [0]
  const smooth = (lng: number, lat: number) => {
    const [x, y] = lngLatToAlbers(lng, lat)
    let [sum, n] = [0, 0]
    for (const dx of near)
      for (const dy of near) {
        const v = heights.at(x + dx, y + dy)
        if (!Number.isNaN(v)) [sum, n] = [sum + v, n + 1]
      }
    return n ? sum / n : NaN
  }
  const slope = slopes(grid, smooth)
  const known = slope.reduce((n, v, i) => n + (grid.inside[i] && !Number.isNaN(v) ? 1 : 0), 0)
  if (!known) throw Error('No ground heights are published for this block.')
  const marked = Uint8Array.from(slope, (v) => (v > STEEP_PERCENT ? 1 : 0))
  withoutSpecks(grid, marked, LEAST_STEEP_HA / cellHa(grid))
  const found = outlineOf(grid, marked)
  const steep = found && intersection(own, toAlbers(found))

  const quads: Geometry[] = []
  let [deepestM, widestM] = [0, 0]
  const box = own.getEnvelopeInternal()
  for (const line of streams) {
    const points = line.map(([lng, lat]) => lngLatToAlbers(lng, lat) as Point)
    if (points.length < 2) continue
    let run: Section[] = []
    const end = () => {
      if (run.length >= LEAST_RUN) {
        for (let i = 1; i < run.length; i++) {
          const [a, b] = [run[i - 1], run[i]]
          for (const ring of [
            [a.left, a.right, b.right, a.left],
            [a.left, b.right, b.left, a.left],
          ])
            quads.push(toAlbers({ type: 'Polygon', coordinates: [ring.map(([x, y]) => albersToLngLat(x, y))] }))
        }
        deepestM = Math.max(deepestM, ...run.map((s) => s.depth))
        widestM = Math.max(widestM, ...run.map((s) => s.width))
      }
      run = []
    }
    for (const { at, way } of along(points, lidar ? 10 : 15)) {
      const close =
        at[0] > box.getMinX() - REACH_M &&
        at[0] < box.getMaxX() + REACH_M &&
        at[1] > box.getMinY() - REACH_M &&
        at[1] < box.getMaxY() + REACH_M
      const section = close ? acrossStream(at, way, heights) : undefined
      if (section) run.push(section)
      else end()
    }
    end()
  }
  const all = quads.length ? manyUnion(quads.filter((q) => area(q) > 0.01)) : null
  const gullies = all && intersection(own, all)
  const gullyHa = area(gullies) / SQ_M_PER_HA
  // Where a gully overlaps steep ground, it is the gully that explains it.
  const rest = steep && gullies ? robust((a, b) => OverlayOp.difference(a, b) as Geometry, steep, gullies) : steep
  const steepHa = area(rest ?? null) / SQ_M_PER_HA
  return {
    lidar,
    steepHa,
    ...(rest && steepHa > 0.005 ? { steep: toLngLat(rest) } : {}),
    gullyHa,
    gullyM: gullies
      ? linesNearFootprint(toLngLat(gullies), 0, [{ type: 'MultiLineString', coordinates: streams }]).insideM
      : 0,
    // A gully beside the block, not on it, says nothing about this one.
    deepestM: gullies ? deepestM : 0,
    widestM: gullies ? widestM : 0,
    ...(gullies && gullyHa > 0.005 ? { gullies: toLngLat(gullies) } : {}),
  }
}
