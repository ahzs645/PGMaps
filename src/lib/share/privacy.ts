/**
 * What a person chooses to leave out of a share (docs/library-and-sharing.md, **A private copy**).
 * Optional and off by default: with `SHARE_ALL` every share is exactly what it was. One choice serves
 * the outdoors plan, a library list and a recorded track, on the web and in PGMaps Field.
 *
 * It works on the copy that leaves, never on what the person keeps. Pure: no DOM, no storage.
 */
import { haversineKm } from '../geo'

export interface SharePrivacy {
  /** `no-camps` leaves out camps; `routes-only` leaves out every place, note and area. */
  places: 'all' | 'no-camps' | 'routes-only'
  /** Leave out every note, the plan's and the list's own included. */
  hideNotes: boolean
  /** Cut `TRIM_METRES` off both ends of each track. */
  trimEnds: boolean
}

export const TRIM_METRES = 200

/** The default: today's behaviour. */
export const SHARE_ALL: SharePrivacy = { places: 'all', hideNotes: false, trimEnds: false }
/** What turning a private copy on starts from. */
export const PRIVATE_COPY: SharePrivacy = { places: 'routes-only', hideNotes: true, trimEnds: true }

export const PLACE_CHOICES: ReadonlyArray<{ value: SharePrivacy['places']; label: string }> = [
  { value: 'routes-only', label: 'Routes only' },
  { value: 'no-camps', label: 'All but camps' },
  { value: 'all', label: 'All places' },
]

export const isPrivate = (p: SharePrivacy) => p.places !== 'all' || p.hideNotes || p.trimEnds

/** A stored choice read back; anything unreadable is the default. */
export function readSharePrivacy(value: unknown): SharePrivacy {
  if (typeof value !== 'object' || !value) return SHARE_ALL
  const v = value as Partial<Record<keyof SharePrivacy, unknown>>
  return {
    places: v.places === 'no-camps' || v.places === 'routes-only' ? v.places : 'all',
    hideNotes: v.hideNotes === true,
    trimEnds: v.trimEnds === true,
  }
}

/** What was left out, for the line shown after sharing. */
export interface LeftOut {
  places: number
  areas: number
  /** Lines too short to trim, so not shared at all. */
  short: number
  trimmed: number
  notes: number
}
export const NOTHING_LEFT_OUT: LeftOut = { places: 0, areas: 0, short: 0, trimmed: 0, notes: 0 }

const count = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many)

/** "Left out 2 places and 1 note. Trimmed 1 line." Empty when nothing changed. */
export function describeLeftOut(left: LeftOut): string {
  const out = [
    left.places && count(left.places, 'place'),
    left.areas && count(left.areas, 'area'),
    left.notes && count(left.notes, 'note'),
    left.short && count(left.short, 'line') + ' too short to trim',
  ].filter(Boolean) as string[]
  const list = out.length > 1 ? out.slice(0, -1).join(', ') + ' and ' + out.at(-1) : out[0]
  return [list && 'Left out ' + list + '.', left.trimmed && 'Trimmed ' + count(left.trimmed, 'line') + '.']
    .filter(Boolean)
    .join(' ')
}

type Point = readonly [number, number, ...number[]]
export const metresBetween = (a: Point, b: Point) => haversineKm(a[1], a[0], b[1], b[0]) * 1000

/**
 * How much of the start to drop: the index of the first vertex outside the circle of `metres` round
 * the start. The circle, not the length walked, because a phone left recording at camp wanders
 * hundreds of metres without leaving it. `null` when the line never leaves.
 */
export function firstOutside(points: readonly Point[], metres: number): number | null {
  const index = points.findIndex((p) => metresBetween(points[0], p) >= metres)
  return index < 0 ? null : index
}

/** The point where a→b crosses the circle, so a line drawn with few vertices is not cut at the next one. */
function crossing<P extends Point>(centre: Point, a: P, b: P, metres: number): P {
  let inside = 0
  let outside = 1
  const at = (t: number) => a.map((v, i) => v + ((b[i] ?? v) - v) * t) as unknown as P
  for (let i = 0; i < 24; i++) {
    const t = (inside + outside) / 2
    if (metresBetween(centre, at(t)) < metres) inside = t
    else outside = t
  }
  return at(outside)
}

function trimStart<P extends Point>(points: readonly P[], metres: number): P[] | null {
  const index = firstOutside(points, metres)
  if (index === null) return null
  return [crossing(points[0], points[index - 1], points[index], metres), ...points.slice(index)]
}

/** The line without its first and last `metres`; `null` when nothing is left. */
export function trimLine<P extends Point>(
  points: readonly P[],
  { start = true, end = true, metres = TRIM_METRES } = {},
): P[] | null {
  if (points.length < 2) return null
  let line: P[] | null = [...points]
  // Both circles are taken from the line as recorded, so a short line cannot lose its far end twice.
  const first = points[0]
  const last = points[points.length - 1]
  if (start) line = trimStart(line, metres)
  if (line && end) line = trimStart([...line].reverse(), metres)?.reverse() ?? null
  if (!line || line.length < 2) return null
  // What is left must not begin or end back inside a circle being hidden.
  if (start && metresBetween(first, line[line.length - 1]) < metres - 1) return null
  if (end && metresBetween(last, line[0]) < metres - 1) return null
  return line
}

/** The fixes of a recording that may be shared, as `slice` bounds: whole fixes only, none invented. */
export function trimmedRange(points: readonly Point[], metres = TRIM_METRES): [from: number, to: number] | null {
  if (points.length < 2) return null
  const from = firstOutside(points, metres)
  const back = firstOutside([...points].reverse(), metres)
  if (from === null || back === null) return null
  const to = points.length - back
  return to - from >= 2 ? [from, to] : null
}

/**
 * A line as it may be shared: both ends trimmed when `trim`, and an end that lies at a hidden place
 * trimmed whatever the choice, because it would point at what was left out.
 */
export function shareableLine<P extends Point>(
  points: readonly P[],
  hidden: readonly Point[],
  trim: boolean,
): { line: P[] | null; trimmed: boolean } {
  const near = (p: P | undefined) => !!p && hidden.some((h) => metresBetween(h, p) < TRIM_METRES)
  const start = trim || near(points[0])
  const end = trim || near(points[points.length - 1])
  if (!start && !end) return { line: [...points], trimmed: false }
  let line = trimLine(points, { start, end })
  // A line can leave its own end's circle and still be beside the hidden place.
  while (line && near(line[0])) line = line.length > 2 ? line.slice(1) : null
  while (line && near(line[line.length - 1])) line = line.length > 2 ? line.slice(0, -1) : null
  return { line, trimmed: !!line }
}
