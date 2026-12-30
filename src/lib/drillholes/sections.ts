/**
 * Cross sections drawn by a report's own geologists, traced as lines with a place and a height. A bed's top is read
 * along its line as if there were holes there; a fault's line gives its slope. Free of DOM access. The file is in
 * docs/drillhole-explorer.md ("Cross sections").
 */
import type { Fault, Slope } from './faults'
import { parseCsvRows } from '@/lib/parseCsv'
import { eastOf, southOf, type Frame, type Point } from './geometry'
import type { LayerHole } from './layers'
import { PackageError, type Table } from './package'

export interface SectionLine {
  section: string
  kind: 'top' | 'fault'
  /** The bed under a top, or the fault. */
  name: string
  points: Point[]
}

export const SECTION_COLUMNS = ['ar', 'section', 'line', 'kind', 'name', 'lon', 'lat', 'elev'] as const

/** A report's section lines in its holes' own metres. A file without report numbers is all of one. */
export function sectionLines({ rows, at }: Table, report: string, frame: Frame): SectionLine[] {
  const lines = new Map<string, SectionLine>()
  for (const row of rows) {
    if (at.ar !== undefined && row[at.ar] !== report) continue
    const kind = row[at.kind]
    const [lon, lat, elevation] = [row[at.lon], row[at.lat], row[at.elev]].map((text) => (text?.trim() ? +text : NaN))
    if ((kind !== 'top' && kind !== 'fault') || ![lon, lat, elevation].every(Number.isFinite)) continue
    const key = `${row[at.section]}\n${row[at.line]}`
    const line = lines.get(key) ?? { section: row[at.section], kind, name: row[at.name].trim(), points: [] }
    lines.set(key, line)
    line.points.push([eastOf(frame, lon), elevation - frame.level, southOf(frame, lat)])
  }
  return [...lines.values()].filter(({ points }) => points.length > 1)
}

/** Places read along each section. */
const STATIONS = 30
const LEAST_APART_M = 5

const level = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[2] - b[2])

/** Bed tops down each of a set of places along the sections, told as holes for `layerModel`. */
export function sectionHoles(lines: readonly SectionLine[]): LayerHole[] {
  const sections = new Map<string, SectionLine[]>()
  for (const line of lines)
    if (line.kind === 'top') sections.set(line.section, [...(sections.get(line.section) ?? []), line])
  return [...sections].flatMap(([section, tops]) => {
    const all = tops.flatMap(({ points }) => points)
    const start = all[0]
    const end = all.reduce((far, point) => (level(point, start) > level(far, start) ? point : far))
    const other = all.reduce((far, point) => (level(point, end) > level(far, end) ? point : far))
    const length = level(end, other)
    if (length < LEAST_APART_M) return []
    const [east, south] = [(end[0] - other[0]) / length, (end[2] - other[2]) / length]
    const alongOf = ([x, , y]: Point) => (x - other[0]) * east + (y - other[2]) * south
    const step = Math.max(LEAST_APART_M, length / STATIONS)
    return Array.from({ length: Math.floor(length / step) + 1 }, (_, station) => station * step).flatMap(
      (along): LayerHole[] => {
        const met = tops
          .flatMap(({ name, points }) => {
            for (let index = 1; index < points.length; index++) {
              const [a, b] = [points[index - 1], points[index]]
              const [from, to] = [alongOf(a), alongOf(b)]
              if (from === to || Math.min(from, to) > along || Math.max(from, to) < along) continue
              const share = (along - from) / (to - from)
              return [{ name, at: [0, 1, 2].map((axis) => a[axis] + (b[axis] - a[axis]) * share) as unknown as Point }]
            }
            return []
          })
          .sort((a, b) => b.at[1] - a.at[1])
        if (!met.length) return []
        const deepest = met[met.length - 1].at
        return [
          {
            id: `${section} ${along.toFixed(0)}`,
            section,
            // A line that stops was not followed further, which is not the same as the bed ending.
            topsOnly: true,
            top: met[0].at,
            end: deepest,
            rock: null,
            shortOfRock: false,
            // Not a start on the ground, so it says nothing of where that is.
            underground: true,
            beds: met.map(({ name, at }, index) => ({
              key: name.toLowerCase().replace(/\s+/g, ' '),
              name,
              loose: false,
              top: at,
              base: met[index + 1]?.at ?? at,
              worn: false,
              open: index === met.length - 1,
            })),
          },
        ]
      },
    )
  })
}

const RADIANS = Math.PI / 180
/** How far a fault seen in one section is carried to either side of it. */
const ONE_SECTION_M = 250
const PAST_SECTIONS = 0.25

/** The direction points vary in least: a plane's own, by turns of the matrix that favours it. */
function normalOf(points: readonly Point[]): Point {
  const middle = [0, 1, 2].map((axis) => points.reduce((sum, point) => sum + point[axis], 0) / points.length)
  const spread = [0, 1, 2].map((a) =>
    [0, 1, 2].map((b) => points.reduce((sum, point) => sum + (point[a] - middle[a]) * (point[b] - middle[b]), 0)),
  )
  const whole = spread[0][0] + spread[1][1] + spread[2][2]
  let normal = [0.6, 0.3, 0.74]
  for (let turn = 0; turn < 300; turn++) {
    const next = [0, 1, 2].map(
      (a) => whole * normal[a] - spread[a].reduce((sum, value, b) => sum + value * normal[b], 0),
    )
    const length = Math.hypot(...next) || 1
    normal = next.map((value) => value / length)
  }
  return normal as unknown as Point
}

/**
 * Faults from their lines in sections. One of the same name in two or more is a plane through them all; one seen once
 * is taken to run square to its section, which makes its slope the least it can be.
 */
export function sectionFaults(lines: readonly SectionLine[]): Fault[] {
  const named = new Map<string, SectionLine[]>()
  lines
    .filter(({ kind }) => kind === 'fault')
    .forEach((line, index) => {
      const key = line.name.toLowerCase() || `line ${index}`
      named.set(key, [...(named.get(key) ?? []), line])
    })
  return [...named.values()].flatMap((seen): Fault[] => {
    const highest = seen.map(({ points }) => points.reduce((most, point) => (point[1] > most[1] ? point : most)))
    const points = seen.flatMap((line) => line.points)
    let normal: Point
    if (new Set(seen.map(({ section }) => section)).size > 1) normal = normalOf(points)
    else {
      const lowest = points.reduce((least, point) => (point[1] < least[1] ? point : least))
      const run = [lowest[0] - highest[0][0], lowest[2] - highest[0][2]]
      const down = highest[0][1] - lowest[1]
      const flat = Math.hypot(...run)
      if (!(down > 0)) return []
      if (flat < 1) return []
      normal = [(run[0] / flat) * down, flat, (run[1] / flat) * down]
    }
    // Up-pointing, a plane's level part points the way it goes down.
    const [east, up, south] = normal[1] < 0 ? normal.map((value) => -value) : normal
    const flat = Math.hypot(east, south)
    if (flat < 1e-6) return []
    const slope: Slope = {
      dip: Math.atan2(flat, up) / RADIANS,
      toward: (Math.atan2(east, -south) / RADIANS + 360) % 360,
      off: NaN,
      how: 'sections',
    }
    const strike = [-south / flat, east / flat]
    const middle = [0, 1, 2].map((axis) => highest.reduce((sum, point) => sum + point[axis], 0) / highest.length)
    const along = highest.map((point) => (point[0] - middle[0]) * strike[0] + (point[2] - middle[2]) * strike[1])
    const span = Math.max(...along) - Math.min(...along)
    const ends = [
      Math.min(...along) - Math.max(ONE_SECTION_M, span * PAST_SECTIONS),
      Math.max(...along) + Math.max(ONE_SECTION_M, span * PAST_SECTIONS),
    ]
    const at = (metres: number) => [middle[0] + strike[0] * metres, middle[2] + strike[1] * metres] as const
    return [
      {
        name: seen[0].name,
        kind: '',
        slope,
        pieces: [{ at: [...at(ends[0]), ...at(ends[1])], up: middle[1] }],
      },
    ]
  })
}

/** A file of section lines a person opens beside their holes. */
export function readSections(text: string): Table {
  const [heading = [], ...rows] = parseCsvRows(text)
  const at = Object.fromEntries(heading.map((column, index) => [column.trim().toLowerCase(), index]))
  const missing = SECTION_COLUMNS.filter((column) => column !== 'ar' && at[column] === undefined)
  if (missing.length) throw new PackageError(`This file has no ${missing.join(', ')} column.`)
  return { rows, at }
}
