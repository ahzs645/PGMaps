/** Which part of a line each condition touches, and where lines and rivers cross. Metres along the drawn route. */
import {
  lineLength,
  metresBetween,
  nearestOnLine,
  stationAlong,
} from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import type { RiskLevel } from '@pgmaps/geo-toolkit/calculations/watch'
import type { Intervention, Point, TwinCondition, TwinLine, TwinSite } from './model'

export interface Exposure {
  line: string
  from: number
  to: number
  level: Exclude<RiskLevel, 'low'>
}

const routes = new WeakMap<TwinLine, Point[]>()
/**
 * The route a line is drawn on: tower to tower where it has towers. The mapped path of the same line starts elsewhere
 * and bends differently, so distances along the two do not match.
 */
export function drawnRoute(line: TwinLine): Point[] {
  let route = routes.get(line)
  if (!route) routes.set(line, (route = line.supports?.route.map(({ point }) => point) ?? line.path))
  return route
}
/** Every line of an asset. Two circuits on one right-of-way are one asset. */
export const linesOf = (site: TwinSite, asset: string) =>
  site.lines.filter((line) => line.asset === asset || line.id === asset)

/** How far either side of its place a condition threatens its line, metres, by kind. */
const reaches: Partial<Record<TwinCondition['kind'], number>> = {
  rupture: 700,
  digging: 60,
  erosion: 180,
  slope: 220,
  clearance: 90,
}
const STEP = 200
export const inside = ([x, y]: Point, ring: readonly Point[]) => {
  let odd = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, ay], [bx, by]] = [ring[i], ring[j]]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd
  }
  return odd
}

/** Where a fire's edge and an asset's lines are closest: the edge, the line, and how far apart. */
export function frontOf(site: TwinSite, asset: string, ring: readonly Point[]) {
  let best: { point: Point; onto: Point; distance: number; line: string; along: number } | null = null
  for (const line of linesOf(site, asset)) {
    const route = drawnRoute(line)
    for (const point of ring) {
      const near = nearestOnLine(point, route)
      if (!best || near.distance < best.distance)
        best = { point, onto: near.point, distance: near.distance, line: line.id, along: near.along }
    }
  }
  return best
}

/**
 * The stretches a condition threatens. A fire's follow its edge: red within the high-risk distance of it now, amber
 * where the outlook has it inside a day. The rest reach a fixed distance either side of the nearest point of the line.
 */
export function exposureOf(
  site: TwinSite,
  item: TwinCondition,
  level: RiskLevel,
  time: number,
  items: readonly Intervention[] = [],
): Exposure[] {
  if (level === 'low') return []
  const lines = linesOf(site, item.asset)
  if (item.stretch)
    return lines.slice(0, 1).map((line) => ({ line: line.id, from: item.stretch![0], to: item.stretch![1], level }))
  if (item.kind === 'fire' && site.fire) {
    const now = site.fire.outlineAt(time, items)
    const next = site.fire.outlineAt(Math.max(0, time) + 24, items)
    if (now.length < 4) return []
    const near = item.unit === 'km' ? item.rule.high * 1000 : 300
    const out = lines.flatMap((line) => {
      const route = drawnRoute(line)
      const length = lineLength(route)
      const found: Exposure[] = []
      for (let along = 0; along <= length; along += STEP) {
        const { point } = stationAlong(route, along)
        const state =
          inside(point, now) || nearestOnLine(point, now).distance <= near
            ? 'high'
            : inside(point, next)
              ? 'medium'
              : null
        const last = found[found.length - 1]
        if (!state) continue
        if (last && last.level === state && along - last.to <= STEP * 1.01) last.to = Math.min(length, along + STEP / 2)
        else
          found.push({
            line: line.id,
            from: Math.max(0, along - STEP / 2),
            to: Math.min(length, along + STEP / 2),
            level: state,
          })
      }
      return found
    })
    if (out.length) return out
    // Nothing is reached inside a day: mark the place the edge is closest to.
    const front = frontOf(site, item.asset, now)
    return front ? [{ line: front.line, from: Math.max(0, front.along - 600), to: front.along + 600, level }] : []
  }
  const reach = reaches[item.kind]
  if (!reach) return []
  return lines.slice(0, 1).flatMap((line) => {
    const route = drawnRoute(line)
    const { along, distance } = nearestOnLine(item.point, route)
    // A slope above an access road, say, is the line's condition but not on the line.
    return distance > 1200
      ? []
      : [{ line: line.id, from: Math.max(0, along - reach), to: Math.min(lineLength(route), along + reach), level }]
  })
}

export interface Crossing {
  id: string
  /** The pipeline that is crossed. */
  line: string
  kind: 'pipe' | 'power' | 'river'
  /** What it meets there. */
  other: string
  /** The other line's id, where it is a line. */
  otherLine?: string
  point: Point
  /** Metres along the pipeline. */
  along: number
}
const crossingsBySite = new WeakMap<TwinSite, Crossing[]>()
/** Every place a pipeline meets another line or the river, by the mapped routes. Meetings within 250 m count once. */
export function crossingsOf(site: TwinSite): Crossing[] {
  let list = crossingsBySite.get(site)
  if (list) return list
  list = []
  const pipes = site.lines.filter((line) => line.kind === 'pipe')
  const others: { kind: Crossing['kind']; name: string; id?: string; path: readonly Point[] }[] = [
    ...site.river.map((path) => ({ kind: 'river' as const, name: 'the river', path })),
    ...site.lines.map((line) => ({ kind: line.kind, name: line.name, id: line.id, path: drawnRoute(line) })),
  ]
  pipes.forEach((pipe, order) => {
    for (const other of others) {
      // Two pipes meet once, not once from each side.
      if (
        other.id &&
        pipes.findIndex((line) => line.id === other.id) >= 0 &&
        pipes.findIndex((line) => line.id === other.id) <= order
      )
        continue
      for (const [point, along] of meetings(pipe.path, other.path)) {
        if (
          list!.some((item) => item.line === pipe.id && item.other === other.name && Math.abs(item.along - along) < 250)
        )
          continue
        list!.push({
          id: `${pipe.id}-${other.id ?? 'river'}-${Math.round(along)}`,
          line: pipe.id,
          kind: other.kind,
          other: other.name,
          otherLine: other.id,
          point,
          along,
        })
      }
    }
  })
  list.sort((a, b) => a.along - b.along)
  crossingsBySite.set(site, list)
  return list
}
export function meetings(a: readonly Point[], b: readonly Point[]): [Point, number][] {
  const out: [Point, number][] = []
  let along = 0
  for (let i = 1; i < a.length; i++) {
    const [p, q] = [a[i - 1], a[i]]
    const length = metresBetween(p, q)
    for (let j = 1; j < b.length; j++) {
      const [r, s] = [b[j - 1], b[j]]
      const [dx, dy, ex, ey] = [q[0] - p[0], q[1] - p[1], s[0] - r[0], s[1] - r[1]]
      const cross = dx * ey - dy * ex
      if (!cross) continue
      const t = ((r[0] - p[0]) * ey - (r[1] - p[1]) * ex) / cross
      const u = ((r[0] - p[0]) * dy - (r[1] - p[1]) * dx) / cross
      if (t >= 0 && t < 1 && u >= 0 && u < 1) out.push([[p[0] + dx * t, p[1] + dy * t], along + t * length])
    }
    along += length
  }
  return out.sort((x, y) => x[1] - y[1])
}

/** Metres either side of a pipe where a dig needs the company's consent and a locate. */
const PROTECTED = 30
export interface SharedGround {
  /** The two pipelines, and the stretch in metres along the first. */
  lines: [string, string]
  from: number
  to: number
  /** Metres between them at their closest here. */
  closest: number
}
const sharedBySite = new WeakMap<TwinSite, SharedGround[]>()
/** Where two pipelines run so close that their protected strips overlap: one event there can reach both. */
export function sharedGround(site: TwinSite): SharedGround[] {
  let list = sharedBySite.get(site)
  if (list) return list
  list = []
  const pipes = site.lines.filter((line) => line.kind === 'pipe')
  for (const [i, a] of pipes.entries())
    for (const b of pipes.slice(i + 1)) {
      const length = lineLength(a.path)
      let run: SharedGround | null = null
      for (let along = 0; along <= length; along += 50) {
        const { distance } = nearestOnLine(stationAlong(a.path, along).point, b.path)
        if (distance < PROTECTED * 2) {
          // A gap shorter than the strips themselves does not part a stretch.
          if (!run || along - run.to > 200)
            list.push((run = { lines: [a.id, b.id], from: along, to: along, closest: distance }))
          run.to = along
          run.closest = Math.min(run.closest, distance)
        }
      }
    }
  // Read every 50 m, a crossing can fall between two readings.
  for (const item of list)
    if (
      crossingsOf(site).some(
        ({ kind, line, along }) =>
          kind === 'pipe' && line === item.lines[0] && along > item.from - 60 && along < item.to + 60,
      )
    )
      item.closest = 0
  sharedBySite.set(site, list)
  return list
}

/** The way a fire runs furthest: a point of its edge now, and where the same point is on each later edge. */
export function runOf(rings: readonly (readonly Point[])[]): Point[] {
  const [now, ...later] = rings
  const end = later[later.length - 1]
  if (!end || now.length < 4 || rings.some((ring) => ring.length !== now.length)) return []
  let [best, most] = [0, 0]
  now.forEach((point, i) => {
    const metres = metresBetween(point, end[i])
    if (metres > most) [best, most] = [i, metres]
  })
  return most > 200 ? rings.map((ring) => ring[best]) : []
}
