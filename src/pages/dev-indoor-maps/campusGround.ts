/**
 * The campus's bare ground from LiDAR, and the slope of a walk over it.
 *
 * `campus-ground.bin` (scripts/indoor-maps/prepare-ground.py) holds LidarBC's 1 m terrain every 2 m.
 * Cells under a roof or far from a ground return are left out, so a walk through a building has no
 * height rather than an invented one. Heights are the ground's: a stair, curb or ramp narrower than
 * the grid is not seen, so nothing here shows that a path is step-free.
 */
import { walkingMinutes as minutes } from '../../lib/routeTools/indoorTiming'
import { groundDistance } from '../dev-georeference/transforms'
import { slopeColours, type IndoorLegendEntry } from './presentation'

// Written out rather than taken from walking.ts, which reaches the indoor toolkit and its worker.
type XY = [number, number]
interface WalkingPaths {
  nodes: Record<string, { coordinate: XY }>
  edges: readonly { id: string; from: string; to: string; sourceRoute?: string | null }[]
}

export interface GroundGrid {
  west: number
  north: number
  /** Degrees a column and a row. */
  step: number[]
  columns: number
  rows: number
  /** Metres that a packed zero centimetres stands for. Zero itself means not measured. */
  base: number
}

export type GroundHeight = (at: readonly number[]) => number | null

/** Bilinear height in metres (CGVD2013); null where fewer than three of the four cells are measured. */
export function groundReader(grid: GroundGrid, bytes: Uint8Array): GroundHeight {
  const { west, north, step, columns, rows, base } = grid
  if (bytes.byteLength !== columns * rows * 2) throw Error('The campus ground file does not match its grid.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return ([lng, lat]) => {
    const x = (lng - west) / step[0] - 0.5
    const y = (north - lat) / step[1] - 0.5
    const i = Math.floor(x)
    const j = Math.floor(y)
    let sum = 0
    let weight = 0
    let count = 0
    for (const [a, b] of [
      [i, j],
      [i + 1, j],
      [i, j + 1],
      [i + 1, j + 1],
    ]) {
      if (a < 0 || b < 0 || a >= columns || b >= rows) continue
      const packed = view.getUint16((b * columns + a) * 2, true)
      if (!packed) continue
      const share = (1 - Math.abs(x - a)) * (1 - Math.abs(y - b))
      sum += share * packed
      weight += share
      count++
    }
    return count >= 3 && weight > 0.2 ? base + sum / weight / 100 : null
  }
}

/** Metres between the points a walk is read at. */
const SPACING = 2
/** A grade is the rise over this many metres: long enough to pass over the LiDAR's own few centimetres. */
const GRADE_RUN = 8
/** A rise or fall counts toward the climb once it is this big, so centimetre noise does not add up. */
const CLIMB_STEP = 0.5

export interface WalkPoint {
  /** Metres from the start. */
  distance: number
  coordinate: XY
  height: number | null
  /** Signed percent in the direction of travel; null near unmeasured ground. */
  grade: number | null
}

export interface WalkProfile {
  points: WalkPoint[]
  metres: number
  climb: number
  descent: number
  /** The steepest stretch, up or down. */
  steepest: WalkPoint | null
  /** Metres of the walk with a height. */
  measured: number
}

const sampleCount = (length: number) => Math.max(1, Math.round(length / SPACING))

function walkPoints(line: readonly XY[], heightAt: GroundHeight): WalkPoint[] {
  const points: WalkPoint[] = []
  let travelled = 0
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]]
    const length = groundDistance(a, b)
    if (!(length > 0)) continue
    const parts = sampleCount(length)
    for (let k = points.length ? 1 : 0; k <= parts; k++) {
      const t = k / parts
      const coordinate: XY = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
      points.push({ distance: travelled + t * length, coordinate, height: heightAt(coordinate), grade: null })
    }
    travelled += length
  }
  return points
}

/** Straight-line fit of the heights within half a run either side; null without enough of them. */
function addGrades(points: WalkPoint[]) {
  let from = 0
  for (const point of points) {
    while (points[from].distance < point.distance - GRADE_RUN / 2) from++
    let n = 0
    let sd = 0
    let sh = 0
    let sdd = 0
    let sdh = 0
    let low = Infinity
    let high = -Infinity
    for (let k = from; k < points.length && points[k].distance <= point.distance + GRADE_RUN / 2; k++) {
      const { height } = points[k]
      if (height === null) continue
      const d = points[k].distance - point.distance
      n++
      sd += d
      sh += height
      sdd += d * d
      sdh += d * height
      low = Math.min(low, d)
      high = Math.max(high, d)
    }
    const spread = n * sdd - sd * sd
    if (point.height !== null && n >= 3 && high - low >= (GRADE_RUN - SPACING) / 2 && spread > 0)
      point.grade = (100 * (n * sdh - sd * sh)) / spread
  }
}

export function walkProfile(line: readonly XY[], heightAt: GroundHeight): WalkProfile {
  const points = walkPoints(line, heightAt)
  addGrades(points)
  let climb = 0
  let descent = 0
  let measured = 0
  let mark: number | null = null
  let steepest: WalkPoint | null = null
  points.forEach((point, i) => {
    if (point.grade !== null && Math.abs(point.grade) > Math.abs(steepest?.grade ?? 0)) steepest = point
    if (point.height === null) return
    const before = points[i - 1]
    if (before && before.height !== null) measured += point.distance - before.distance
    mark ??= point.height
    const change = point.height - mark
    if (Math.abs(change) < CLIMB_STEP) return
    if (change > 0) climb += change
    else descent -= change
    mark = point.height
  })
  return { points, metres: points.at(-1)?.distance ?? 0, climb, descent, steepest, measured }
}

/**
 * Grade classes. 1:20 (5%) is where a walk counts as a ramp in accessible design and 1:12 (8.3%) the
 * steepest a ramp is built, so the breaks mean something to a person on wheels.
 */
export const slopeClasses = [
  { id: 'gentle', upTo: 5, label: 'Under 5%' },
  { id: 'ramp', upTo: 100 / 12, label: '5 to 8% · ramp' },
  { id: 'steep', upTo: 12, label: '8 to 12% · steep' },
  { id: 'very-steep', upTo: Infinity, label: 'Over 12% · stairs or bank' },
] as const
export type SlopeClass = (typeof slopeClasses)[number]['id'] | 'unmeasured'

/**
 * Past this a drop is a stair, a wall or the bank beside a path whose trace is a little off, not a
 * grade anyone walks: say so instead of quoting the number.
 */
export const STEEPEST_WALKED = 20
export const gradeLabel = (value: number) =>
  Math.abs(value) > STEEPEST_WALKED ? 'over ' + STEEPEST_WALKED + '%' : Math.round(Math.abs(value)) + '%'

/** The key to paths coloured by slope. */
export const slopeLegend = (): IndoorLegendEntry[] =>
  slopeClasses.map(({ id, label }) => ({ id: 'slope-' + id, label, colour: slopeColours[id], symbol: 'line' }))

export const slopeClass = (grade: number | null): SlopeClass =>
  grade === null ? 'unmeasured' : slopeClasses.find((c) => Math.abs(grade) < c.upTo)!.id

/** Runs of one slope class along a walk, each starting where the last ended. */
export function slopeRuns(points: readonly WalkPoint[]) {
  const runs: { slope: SlopeClass; coordinates: XY[] }[] = []
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]]
    const slope =
      a.grade === null || b.grade === null ? slopeClass(b.grade ?? a.grade) : slopeClass((a.grade + b.grade) / 2)
    const last = runs.at(-1)
    if (last?.slope === slope) last.coordinates.push(b.coordinate)
    else runs.push({ slope, coordinates: [a.coordinate, b.coordinate] })
  }
  return runs
}

/**
 * The walking network coloured by slope. Consecutive edges of one path are read as one line: most
 * edges are shorter than the run a grade needs.
 */
export function networkSlopes(
  {
    walks,
    drawnSection,
  }: {
    walks: WalkingPaths
    drawnSection?: (id: string, from: number, to: number) => XY[] | undefined
  },
  heightAt: GroundHeight,
) {
  const features: GeoJSON.Feature<GeoJSON.LineString, { id: string; slope: SlopeClass }>[] = []
  const metres = { gentle: 0, ramp: 0, steep: 0, 'very-steep': 0, unmeasured: 0 } as Record<SlopeClass, number>
  /** Each path's steepest grade, in percent. */
  const steepest = new Map<string, number>()
  let line: XY[] = []
  const spans: (XY[] | undefined)[] = []
  let path: string | null = null
  let end = ''
  const flush = () => {
    if (path === null || line.length < 2) return
    const profile = walkProfile(line, heightAt)
    if (profile.steepest) steepest.set(path, Math.max(steepest.get(path) ?? 0, Math.abs(profile.steepest.grade!)))
    let sample = 0
    for (const run of slopeRuns(profile.points)) {
      // Keep the measured grade and length. Only the coloured stroke follows the bend.
      const coordinates: XY[] = []
      for (let i = 1; i < run.coordinates.length; i++) {
        const a = run.coordinates[i - 1],
          b = run.coordinates[i]
        metres[run.slope] += groundDistance(a, b)
        const span = spans[sample++] ?? [a, b]
        if (!coordinates.length) coordinates.push(span[0])
        coordinates.push(...span.slice(1))
      }
      features.push({
        type: 'Feature',
        properties: { id: path, slope: run.slope },
        geometry: { type: 'LineString', coordinates },
      })
    }
  }
  for (const edge of walks.edges) {
    if (!edge.sourceRoute) continue
    if (edge.sourceRoute !== path || edge.from !== end) {
      flush()
      spans.length = 0
      path = edge.sourceRoute
      line = [walks.nodes[edge.from].coordinate]
    }
    const next = walks.nodes[edge.to].coordinate
    const parts = sampleCount(groundDistance(line.at(-1)!, next))
    for (let i = 0; i < parts; i++) spans.push(drawnSection?.(edge.id, i / parts, (i + 1) / parts))
    line.push(next)
    end = edge.to
  }
  flush()
  const lines: GeoJSON.FeatureCollection<GeoJSON.LineString, { id: string; slope: SlopeClass }> = {
    type: 'FeatureCollection',
    features,
  }
  return { lines, metres, steepest }
}

export type NetworkSlopes = ReturnType<typeof networkSlopes>

/** Several legs of one trip on one distance axis; the indoor stretches between them are left out. */
export function joinProfiles(profiles: readonly WalkProfile[]): WalkProfile {
  const points: WalkPoint[] = []
  let metres = 0
  let steepest: WalkPoint | null = null
  for (const profile of profiles) {
    for (const point of profile.points) {
      const moved = { ...point, distance: point.distance + metres }
      points.push(moved)
      if (point === profile.steepest && Math.abs(point.grade!) > Math.abs(steepest?.grade ?? 0)) steepest = moved
    }
    metres += profile.metres
  }
  const sum = (key: 'climb' | 'descent' | 'measured') => profiles.reduce((total, p) => total + p[key], 0)
  return { points, metres, climb: sum('climb'), descent: sum('descent'), steepest, measured: sum('measured') }
}

export const walkingMinutes = (metres: number) => minutes(metres)

/** How far the ground at a door is from its floor, given where Floor 1 stands. */
export function floorOffset(door: { height: number; ground: number }, floor1: number) {
  return door.ground - (floor1 + door.height)
}
/** Doors tie to the ground within this; past it a storey, a stair or the wrong door lies between. */
export const FLOOR_AGREES = 1.5
