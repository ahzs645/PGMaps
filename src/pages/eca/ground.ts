/**
 * What else a watershed is judged on beside its ECA: roads, roads beside streams, stream crossings, and how much of
 * its clearing is on the high ground whose snow feeds the spring peak. Measured in BC Albers. DOM- and network-free.
 *
 * The indicators and classes are the province's cumulative effects protocol for aquatic ecosystems (interim, version
 * 1.3, December 2020, pp. 12–16). The snow weighting is the 1995 Interior Watershed Assessment Procedure guidebook's
 * (appendices 4 and 8); later guidance leaves the weight to a hydrologist. All of them are screens, never limits.
 */
import type { Position } from 'geojson'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { shapeParts, type Shape } from '@/lib/forestry/wfsReads'
import { estimate, type footprint } from './model'
import type { Scenario } from './room'

export const PROTOCOL =
  'https://www2.gov.bc.ca/assets/gov/environment/natural-resource-stewardship/cumulative-effects/protocols/cef-aquatic-ecosystems-protocol-dec2020.pdf'
export const SNOW_GUIDE =
  'https://www.for.gov.bc.ca/ftp/hfp/external/!publish/FPC%20archive/old%20web%20site%20contents/fpc/fpcguide/iwap/'

/** A road is beside a stream within this, metres. */
const BESIDE_M = 100
/** A tenure road within this of an atlas road is the same road, metres. */
const SAME_ROAD_M = 7
/** Two crossings of one stream within this are one place, metres. */
const SAME_CROSSING_M = 15
/** Roads are walked in steps of this, metres. */
const STEP_M = 10
const EDGE_CELL_M = 25
const HEIGHT_CELL_M = 50

/** Clearing above the line that has 60% of the watershed over it counts this many times. */
export const SNOW_WEIGHT = 1.5
const SHARE_ABOVE = 0.6
/** With less relief than this the guidebook takes the whole watershed as one, metres. */
const LEAST_RELIEF_M = 300

type XY = [x: number, y: number]
export interface Stream {
  key: string | number
  line: Position[]
}
const project = (line: Position[]): XY[] => line.map(([lng, lat]) => lngLatToAlbers(lng, lat))

/** Calls back with each run of cells whose centres are in a shape: its row, and its first and last column. */
function eachRun(rings: XY[][], cell: number, run: (row: number, from: number, to: number) => void) {
  let [low, high] = [Infinity, -Infinity]
  for (const ring of rings) for (const [, y] of ring) [low, high] = [Math.min(low, y), Math.max(high, y)]
  for (let row = Math.floor(low / cell); row <= Math.floor(high / cell); row++) {
    const y = (row + 0.5) * cell
    const cuts: number[] = []
    for (const ring of rings)
      for (let i = 1; i < ring.length; i++) {
        const [[x1, y1], [x2, y2]] = [ring[i - 1], ring[i]]
        if (y1 > y !== y2 > y) cuts.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1))
      }
    cuts.sort((a, b) => a - b)
    for (let i = 1; i < cuts.length; i += 2) {
      const [from, to] = [Math.ceil(cuts[i - 1] / cell - 0.5), Math.floor(cuts[i] / cell - 0.5)]
      if (to >= from) run(row, from, to)
    }
  }
}
const ringsOf = (shape: Shape) => shapeParts(shape).flatMap((part) => part.map(project))

/** The ground in a shape, as cells to ask a point of. */
function mask(shape: Shape) {
  const rows = new Map<number, [number, number][]>()
  eachRun(ringsOf(shape), EDGE_CELL_M, (row, from, to) => {
    const runs = rows.get(row)
    if (runs) runs.push([from, to])
    else rows.set(row, [[from, to]])
  })
  return ([x, y]: XY) => {
    const column = Math.floor(x / EDGE_CELL_M)
    return Boolean(rows.get(Math.floor(y / EDGE_CELL_M))?.some(([from, to]) => column >= from && column <= to))
  }
}

interface Segment {
  a: XY
  b: XY
  key: string | number
}
/** Line segments by the 100 m squares they pass, so a point or a road only meets the ones near it. */
class Near {
  private readonly cells = new Map<string, Segment[]>()
  constructor(lines: { key: string | number; line: XY[] }[]) {
    for (const { key, line } of lines)
      for (let i = 1; i < line.length; i++) {
        const segment = { a: line[i - 1], b: line[i], key }
        this.eachCell(segment.a, segment.b, 0, (id) => {
          const cell = this.cells.get(id)
          if (cell) cell.push(segment)
          else this.cells.set(id, [segment])
        })
      }
  }
  private eachCell(a: XY, b: XY, margin: number, call: (id: string) => void) {
    const [x1, x2] = [Math.min(a[0], b[0]) - margin, Math.max(a[0], b[0]) + margin].map((v) => Math.floor(v / BESIDE_M))
    const [y1, y2] = [Math.min(a[1], b[1]) - margin, Math.max(a[1], b[1]) + margin].map((v) => Math.floor(v / BESIDE_M))
    for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) call(`${x},${y}`)
  }
  along(a: XY, b: XY) {
    const found = new Set<Segment>()
    this.eachCell(a, b, 0, (id) => this.cells.get(id)?.forEach((s) => found.add(s)))
    return found
  }
  within(p: XY, metres: number) {
    let hit = false
    this.eachCell(p, p, metres, (id) => {
      hit ||= Boolean(this.cells.get(id)?.some((s) => distance(p, s) <= metres))
    })
    return hit
  }
}
function distance([x, y]: XY, { a, b }: Segment) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length)) : 0
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy)
}
function meet(a: XY, b: XY, { a: c, b: d }: Segment): XY | undefined {
  const cross = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0])
  if (!cross) return
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / cross
  const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / cross
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])] : undefined
}

export interface RoadFigures {
  km: number
  besideKm: number
  crossings: number
}
/** Roads in the watershed: the atlas's, then the tenure roads it does not already have. */
export function measureRoads(basin: Shape, atlas: Position[][], tenure: Position[][], streams: Stream[]): RoadFigures {
  const inside = mask(basin)
  const mapped = atlas.map(project)
  const known = new Near(mapped.map((line) => ({ key: 0, line })))
  const water = new Near(streams.map(({ key, line }) => ({ key, line: project(line) })))
  let [metres, beside] = [0, 0]
  const places = new Map<string | number, XY[]>()
  const walk = (line: XY[], counts: (p: XY) => boolean) => {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]]
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      const steps = Math.max(1, Math.ceil(length / STEP_M))
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps
        const p: XY = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
        if (!counts(p)) continue
        metres += length / steps
        if (water.within(p, BESIDE_M)) beside += length / steps
      }
      for (const stream of water.along(a, b)) {
        const p = meet(a, b, stream)
        if (!p || !counts(p)) continue
        const seen = places.get(stream.key) ?? []
        if (seen.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= SAME_CROSSING_M)) continue
        places.set(stream.key, [...seen, p])
      }
    }
  }
  mapped.forEach((line) => walk(line, inside))
  tenure.map(project).forEach((line) => walk(line, (p) => inside(p) && !known.within(p, SAME_ROAD_M)))
  return {
    km: metres / 1000,
    besideKm: beside / 1000,
    crossings: [...places.values()].reduce((sum, at) => sum + at.length, 0),
  }
}

export interface HighGround {
  lowest: number
  highest: number
  /** The height with 60% of the watershed above it. Null where the relief is too small to split. */
  line: number | null
  /** The share, from 0 to 1, of each shape asked about that lies above the line, in their order. */
  above: number[]
}
/** Where the high ground starts, and how much of each cut or fire is on it. Null when no height was read. */
export function measureHighGround(
  basin: Shape,
  shapes: Shape[],
  heightAt: (lng: number, lat: number) => number,
): HighGround | null {
  const heights = new Map<string, number>()
  const height = (row: number, column: number) => {
    const id = `${row},${column}`
    let z = heights.get(id)
    if (z === undefined) {
      z = heightAt(...albersToLngLat((column + 0.5) * HEIGHT_CELL_M, (row + 0.5) * HEIGHT_CELL_M))
      heights.set(id, z)
    }
    return z
  }
  const read = (shape: Shape) => {
    const found: number[] = []
    eachRun(ringsOf(shape), HEIGHT_CELL_M, (row, from, to) => {
      for (let column = from; column <= to; column++) {
        const z = height(row, column)
        if (Number.isFinite(z)) found.push(z)
      }
    })
    return found
  }
  const all = Float64Array.from(read(basin)).sort()
  if (!all.length) return null
  const [lowest, highest] = [all[0], all[all.length - 1]]
  const line = highest - lowest < LEAST_RELIEF_M ? null : all[Math.floor((1 - SHARE_ABOVE) * all.length)]
  const above = shapes.map((shape) => {
    if (line === null) return 0
    let found = read(shape)
    // A shape too small to hold the middle of a cell is read at one of its corners.
    if (!found.length) {
      const [lng, lat] = shapeParts(shape)[0]?.[0]?.[0] ?? []
      found = [heightAt(lng, lat)]
    }
    return found.filter((z) => z > line).length / found.length
  })
  return { lowest, highest, line, above }
}

export interface GroundFigures {
  roads: RoadFigures
  /** Null when no terrain could be read. */
  high: HighGround | null
  readOn: string
}

export type Level = 'Low' | 'Moderate' | 'High'
export interface Indicator {
  id: 'roads' | 'beside' | 'crossings'
  label: string
  /** For each square kilometre of the watershed. */
  value: number
  unit: string
  total: string
  level: Level
  /** Low is under the first; high is over the second. */
  classes: [number, number]
}
const number = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })
/** The protocol's three indicators, with its classes for the interior. */
export function indicators({ km, besideKm, crossings }: RoadFigures, basinHa: number, sensitive: boolean): Indicator[] {
  const square = basinHa / 100
  const row = (
    id: Indicator['id'],
    label: string,
    unit: string,
    amount: number,
    total: string,
    classes: [number, number],
  ): Indicator => {
    const value = amount / square
    return {
      id,
      label,
      value,
      unit,
      total,
      classes,
      level: value < classes[0] ? 'Low' : value > classes[1] ? 'High' : 'Moderate',
    }
  }
  return [
    row('roads', 'Roads', 'km/km²', km, number.format(km) + ' km', sensitive ? [0.6, 1.2] : [1.5, 2.1]),
    row('beside', 'Roads within 100 m of a stream', 'km/km²', besideKm, number.format(besideKm) + ' km', [0.12, 0.3]),
    row('crossings', 'Stream crossings', 'per km²', crossings, number.format(crossings), [0.24, 0.6]),
  ]
}

/** ECA with clearing above the high-ground line counted 1.5 times, before and after the clearing in a scenario. */
export function snowWeighted(
  { basin, settings, proposal, mapped, planned }: Scenario,
  year: number,
  high: HighGround,
  /** The share of a planned shape above the line. */
  aboveOf: (cut: Shape | undefined) => number,
  block?: Shape,
) {
  const times = (share: number) => 1 + (SNOW_WEIGHT - 1) * share
  const raise = <T extends NonNullable<ReturnType<typeof footprint>>>(cut: T, by: number): T => ({
    ...cut,
    ha: cut.ha * by,
    shares: cut.shares.map((s) => s * by),
  })
  const own = times(aboveOf(block))
  const { before, percent } = estimate(
    { ...basin, rows: basin.rows.map((row, i) => ({ ...row, ha: row.ha * times(high.above[i] ?? 0) })) },
    settings.years,
    settings.fire,
    proposal * own,
    0,
    mapped && raise(mapped, own),
    year,
    planned.map((cut) => raise(cut, times(aboveOf(cut.geometry)))),
  )
  return { before, percent }
}
