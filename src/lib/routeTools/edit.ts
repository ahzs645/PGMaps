/**
 * Editing a route's vertices without changing it in place: every operation takes a line of
 * `[longitude, latitude]` positions and returns a new one (or the same array when nothing changes,
 * so a caller can skip a history step). An index out of range, or an edit that would leave fewer than
 * two vertices, changes nothing.
 *
 * Out and back is explicit: `outAndBack` writes the return as the outbound line reversed, and
 * `outAndBackTurnaround` recognises such a line again, so a saved route needs no extra field to be
 * known as one and old share links keep their format.
 *
 * DOM-free and Hermes-safe (`docs/route-tools.md`).
 */
import { localFrame, samePoint, type LngLat } from './geometry'

/** Vertices a route may hold unless the caller says otherwise: the outdoors plan's per-line cap. */
export const DEFAULT_VERTEX_BUDGET = 400
export const MIN_ROUTE_VERTICES = 2

const valid = (line: readonly LngLat[], index: number) => Number.isInteger(index) && index >= 0 && index < line.length

/** Inserts `point` before `index` (`index === line.length` appends). */
export function insertVertex(line: readonly LngLat[], index: number, point: LngLat): LngLat[] {
  if (!Number.isInteger(index) || index < 0 || index > line.length) return line as LngLat[]
  if (samePoint(line[index - 1], point) || samePoint(line[index], point)) return line as LngLat[]
  return [...line.slice(0, index), point, ...line.slice(index)]
}

export function moveVertex(line: readonly LngLat[], index: number, point: LngLat): LngLat[] {
  if (!valid(line, index) || samePoint(line[index], point)) return line as LngLat[]
  const next = line.slice()
  next[index] = point
  return next
}

/** Removes a vertex unless that would leave fewer than two. */
export function deleteVertex(line: readonly LngLat[], index: number): LngLat[] {
  if (!valid(line, index) || line.length <= MIN_ROUTE_VERTICES) return line as LngLat[]
  return line.filter((_, i) => i !== index)
}

/** Adds a vertex at the end, or at the start with `{ atStart: true }`. A repeat of the end point is ignored. */
export function appendVertex(line: readonly LngLat[], point: LngLat, options: { atStart?: boolean } = {}): LngLat[] {
  if (options.atStart) return samePoint(line[0], point) ? (line as LngLat[]) : [point, ...line]
  return samePoint(line[line.length - 1], point) ? (line as LngLat[]) : [...line, point]
}

/** Adds a run of points (a routed leg) at the end, dropping the leg's first point when it repeats the end. */
export function appendPath(line: readonly LngLat[], path: readonly LngLat[]): LngLat[] {
  let next = line as LngLat[]
  for (const point of path) next = appendVertex(next, point)
  return next
}

export function reverseLine(line: readonly LngLat[]): LngLat[] {
  return line.slice().reverse()
}

/** Splits at an inner vertex; both parts keep it. Null when the index is an end or out of range. */
export function splitLine(line: readonly LngLat[], index: number): [LngLat[], LngLat[]] | null {
  if (!Number.isInteger(index) || index <= 0 || index >= line.length - 1) return null
  return [line.slice(0, index + 1), line.slice(index)]
}

/**
 * Joins `b` onto the end of `a`, turning `b` round when its far end is the nearer one, and keeping
 * one copy of a shared end point. The gap between them, if any, becomes a straight segment.
 */
export function joinLines(a: readonly LngLat[], b: readonly LngLat[]): LngLat[] {
  if (!a.length) return b.slice()
  if (!b.length) return a.slice()
  const frame = localFrame(a[a.length - 1])
  const gap = (p: LngLat) => Math.hypot(...frame.toXY(p))
  const tail = gap(b[b.length - 1]) < gap(b[0]) ? reverseLine(b) : b
  return appendPath(a, tail)
}

/** Closes a loop by returning to the first vertex. Needs three distinct vertices; an already closed line is returned. */
export function closeLoop(line: readonly LngLat[]): LngLat[] {
  if (line.length < 3 || samePoint(line[0], line[line.length - 1])) return line as LngLat[]
  return [...line, line[0]]
}

export function isClosed(line: readonly LngLat[]): boolean {
  return line.length >= 4 && samePoint(line[0], line[line.length - 1])
}

// --- Out and back ----------------------------------------------------------------------------

/**
 * The outbound line followed by the same line reversed, the turnaround written once:
 * A B C becomes A B C B A. A line that already is an out and back is returned unchanged.
 */
export function outAndBack(outbound: readonly LngLat[]): LngLat[] {
  if (outbound.length < 2 || outAndBackTurnaround(outbound) != null) return outbound as LngLat[]
  return [...outbound, ...outbound.slice(0, -1).reverse()]
}

/**
 * The index of the turnaround when the line is an out and back (its second half exactly the first
 * reversed, odd length, at least three vertices), else null.
 */
export function outAndBackTurnaround(line: readonly LngLat[]): number | null {
  if (line.length < 3 || line.length % 2 === 0) return null
  const middle = (line.length - 1) / 2
  for (let i = 0; i < middle; i++) if (!samePoint(line[i], line[line.length - 1 - i])) return null
  return middle
}

/** The outbound half of an out and back, or the line itself when it is not one. */
export function outboundOf(line: readonly LngLat[]): LngLat[] {
  const turn = outAndBackTurnaround(line)
  return turn == null ? (line as LngLat[]) : line.slice(0, turn + 1)
}

/**
 * Applies an edit to an out and back's outbound half and writes the return again, so moving a
 * vertex moves it both ways. A line that is not an out and back is edited as it is.
 */
export function editKeepingOutAndBack(line: readonly LngLat[], edit: (outbound: LngLat[]) => LngLat[]): LngLat[] {
  if (outAndBackTurnaround(line) == null) return edit(line as LngLat[])
  const outbound = outboundOf(line)
  const edited = edit(outbound)
  return edited === outbound ? (line as LngLat[]) : outAndBack(edited)
}

// --- Nearest segment and simplification ------------------------------------------------------

/**
 * The segment of the line nearest `point`: the index to insert at (`segment + 1`), the projected
 * point and its distance in metres. Null for a line with fewer than two vertices.
 */
export function nearestSegment(
  line: readonly LngLat[],
  point: LngLat,
): { insertAt: number; point: LngLat; metres: number; t: number } | null {
  if (line.length < 2) return null
  const frame = localFrame(point)
  let best: { insertAt: number; point: LngLat; metres: number; t: number } | null = null
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = frame.toXY(line[i - 1])
    const [bx, by] = frame.toXY(line[i])
    const vx = bx - ax
    const vy = by - ay
    const length2 = vx * vx + vy * vy
    const t = length2 > 0 ? Math.max(0, Math.min(1, (-ax * vx + -ay * vy) / length2)) : 0
    const x = ax + t * vx
    const y = ay + t * vy
    const metres = Math.hypot(x, y)
    if (!best || metres < best.metres) best = { insertAt: i, point: frame.toLngLat(x, y), metres, t }
  }
  return best
}

function douglasPeucker(xy: ReadonlyArray<[number, number]>, tolerance: number): boolean[] {
  const keep = xy.map((_, i) => i === 0 || i === xy.length - 1)
  const stack: Array<[number, number]> = [[0, xy.length - 1]]
  while (stack.length) {
    const [first, last] = stack.pop()!
    const [ax, ay] = xy[first]
    const [bx, by] = xy[last]
    const vx = bx - ax
    const vy = by - ay
    const length = Math.hypot(vx, vy)
    let farthest = -1
    let distance = tolerance
    for (let i = first + 1; i < last; i++) {
      const [px, py] = xy[i]
      const d = length > 0 ? Math.abs(vx * (ay - py) - (ax - px) * vy) / length : Math.hypot(px - ax, py - ay)
      if (d > distance) {
        distance = d
        farthest = i
      }
    }
    if (farthest >= 0) {
      keep[farthest] = true
      stack.push([first, farthest], [farthest, last])
    }
  }
  return keep
}

/**
 * The line with at most `budget` vertices, keeping both ends and the shape: Douglas–Peucker at the
 * smallest tolerance (found by bisection, in metres) that fits the budget. A line within budget is
 * returned unchanged.
 */
export function simplifyToBudget(line: readonly LngLat[], budget = DEFAULT_VERTEX_BUDGET): LngLat[] {
  const limit = Math.max(MIN_ROUTE_VERTICES, Math.floor(budget))
  if (line.length <= limit) return line as LngLat[]
  const frame = localFrame(line[0])
  const xy = line.map((p) => frame.toXY(p))
  let low = 0
  let high = 1
  const count = (tolerance: number) => douglasPeucker(xy, tolerance).filter(Boolean).length
  while (count(high) > limit && high < 1e7) high *= 2
  for (let i = 0; i < 40 && high - low > 0.01; i++) {
    const mid = (low + high) / 2
    if (count(mid) > limit) low = mid
    else high = mid
  }
  const keep = douglasPeucker(xy, high)
  return line.filter((_, i) => keep[i])
}

// --- Validation ------------------------------------------------------------------------------

export type RouteProblem =
  | { kind: 'too-few'; message: string }
  | { kind: 'over-budget'; message: string }
  | { kind: 'not-finite'; index: number; message: string }
  | { kind: 'off-globe'; index: number; message: string }

/** What is wrong with a line as a route; empty when it is a usable one. */
export function validateRoute(line: readonly LngLat[], options: { budget?: number } = {}): RouteProblem[] {
  const budget = options.budget ?? DEFAULT_VERTEX_BUDGET
  const problems: RouteProblem[] = []
  if (line.length < MIN_ROUTE_VERTICES)
    problems.push({ kind: 'too-few', message: 'A route needs at least two points.' })
  if (line.length > budget)
    problems.push({
      kind: 'over-budget',
      message: `A route can have at most ${budget} points; this one has ${line.length}.`,
    })
  line.forEach(([lng, lat], index) => {
    if (!Number.isFinite(lng) || !Number.isFinite(lat))
      problems.push({ kind: 'not-finite', index, message: `Point ${index + 1} has no position.` })
    else if (Math.abs(lng) > 180 || Math.abs(lat) > 90)
      problems.push({ kind: 'off-globe', index, message: `Point ${index + 1} is off the globe.` })
  })
  return problems
}
