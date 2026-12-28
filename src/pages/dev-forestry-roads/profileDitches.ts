/**
 * The profile's ditches as stretches: where each starts and ends, its bottom's grade and which way
 * water runs in it. Read from the calculated sections' ditch bottoms, so an end is the last station
 * with a ditch, never a place between stations. Pure: no DOM, network or terrain access.
 */
import { signedValue } from './profileAnnotations'

/** A ditch bottom that strays less than this off one straight grade keeps that grade (m). */
export const DITCH_BEND_M = 0.05
/** Left and right bottoms this close at every station are one ditch line on the profile (m). */
export const DITCH_SIDES_MATCH_M = 0.005
/** Least drawn length of a stretch for its labels: shorter ones keep their end marks and tooltip. */
export const DITCH_LABEL_MIN_PX = 120
/** Least drawn length of a stretch for its end marks. */
export const DITCH_END_MARK_MIN_PX = 10

export interface DitchPoint {
  x: number
  design: number | null
}
export interface DitchPiece {
  start: number
  end: number
  startLevel: number
  endLevel: number
  gradePercent: number
}
export interface DitchStretch {
  id: string
  side: 'left' | 'right' | 'both'
  start: number
  end: number
  startLevel: number
  endLevel: number
  points: { x: number; design: number }[]
  /** One straight grade each, in order; none for a ditch at one station alone. */
  pieces: DitchPiece[]
  /** The lowest station when it lies inside the stretch, over `DITCH_BEND_M` below both ends: they drain to it. */
  low: { x: number; level: number } | null
}

const finite = (value: number | null | undefined): value is number => value != null && Number.isFinite(value)

/** Runs of stations with a ditch bottom, in order along the road. */
function runs(points: readonly DitchPoint[]) {
  const out: { x: number; design: number }[][] = []
  let open = false
  for (const p of points) {
    if (!finite(p.design)) {
      open = false
      continue
    }
    if (!open) out.push([])
    open = true
    out[out.length - 1].push({ x: p.x, design: p.design })
  }
  return out
}

/** Straight grades that hold every point within `DITCH_BEND_M`, splitting at the largest bend first. */
function gradePieces(points: readonly { x: number; design: number }[]): DitchPiece[] {
  const breaks = [0, points.length - 1]
  const pending: [number, number][] = [[0, points.length - 1]]
  while (pending.length) {
    const [from, to] = pending.pop()!
    const a = points[from],
      b = points[to]
    let at = -1,
      bend = DITCH_BEND_M
    for (let i = from + 1; i < to; i++) {
      const chord = a.design + ((b.design - a.design) * (points[i].x - a.x)) / (b.x - a.x)
      const off = Math.abs(points[i].design - chord)
      if (off > bend) {
        bend = off
        at = i
      }
    }
    if (at < 0) continue
    breaks.push(at)
    pending.push([from, at], [at, to])
  }
  breaks.sort((a, b) => a - b)
  return breaks.slice(1).flatMap((to, i) => {
    const a = points[breaks[i]],
      b = points[to]
    if (b.x - a.x < 1e-6) return []
    return [
      {
        start: a.x,
        end: b.x,
        startLevel: a.design,
        endLevel: b.design,
        gradePercent: (100 * (b.design - a.design)) / (b.x - a.x),
      },
    ]
  })
}

const sameLine = (a: readonly { x: number; design: number }[], b: readonly { x: number; design: number }[]) =>
  a.length === b.length &&
  a.every((p, i) => Math.abs(p.x - b[i].x) < 1e-6 && Math.abs(p.design - b[i].design) <= DITCH_SIDES_MATCH_M)

function stretch(side: DitchStretch['side'], points: { x: number; design: number }[]): DitchStretch {
  const first = points[0],
    last = points[points.length - 1]
  const lowest = points.reduce((low, p) => (p.design < low.design ? p : low))
  const inside = lowest.design < Math.min(first.design, last.design) - DITCH_BEND_M
  return {
    id: `${side}-${first.x}`,
    side,
    start: first.x,
    end: last.x,
    startLevel: first.design,
    endLevel: last.design,
    points,
    pieces: gradePieces(points),
    low: inside ? { x: lowest.x, level: lowest.design } : null,
  }
}

/** Both sides' ditch stretches in order along the road; two that lie on one line are one, `both`. */
export function ditchStretches(left: readonly DitchPoint[], right: readonly DitchPoint[]): DitchStretch[] {
  const others = runs(right)
  const out = runs(left).map((points) => {
    const twin = others.findIndex((other) => sameLine(points, other))
    if (twin >= 0) others.splice(twin, 1)
    return stretch(twin >= 0 ? 'both' : 'left', points)
  })
  return [...out, ...others.map((points) => stretch('right', points))].sort((a, b) => a.start - b.start)
}

const SIDE_LETTERS = { left: 'L', right: 'R', both: 'L+R' } as const
const SIDE_NAMES = { left: 'Left ditch', right: 'Right ditch', both: 'Left and right ditch' } as const

/** Which way water runs on a grade, as the profile is read: ahead is towards higher stations. */
export const ditchFlow = (gradePercent: number): 'ahead' | 'back' | 'level' => {
  const rounded = Number(gradePercent.toFixed(2))
  return rounded < 0 ? 'ahead' : rounded > 0 ? 'back' : 'level'
}

/** "L −1.54% →": the side, the grade, and an arrow the way the water runs on the drawn profile. */
export function ditchGradeLabel(side: DitchStretch['side'], gradePercent: number) {
  const flow = ditchFlow(gradePercent)
  return `${SIDE_LETTERS[side]} ${signedValue(gradePercent, 2)}${flow === 'ahead' ? ' →' : flow === 'back' ? ' ←' : ''}`
}

/** An end's labels, longest first: "0+180.0 · 643.45", then the level alone. `station` names a chainage. */
export const ditchEndLabels = (chainage: number, level: number, station: (chainage: number) => string) => [
  `${station(chainage)} · ${level.toFixed(2)}`,
  level.toFixed(2),
]

/** The whole stretch in words, for its tooltip. */
export function ditchDetail(ditch: DitchStretch, station: (chainage: number) => string) {
  const at = (chainage: number, level: number) => `${station(chainage)} (${level.toFixed(2)} m)`
  const name = SIDE_NAMES[ditch.side]
  if (!ditch.pieces.length) return `${name} at one calculated station, ${at(ditch.start, ditch.startLevel)}.`
  const grades = ditch.pieces.map((piece) => {
    const flow = ditchFlow(piece.gradePercent)
    const water = flow === 'level' ? 'level' : `water runs ${flow}`
    return ditch.pieces.length === 1
      ? `${signedValue(piece.gradePercent, 2)}, ${water}`
      : `${signedValue(piece.gradePercent, 2)} to ${station(piece.end)}, ${water}`
  })
  return `${name} bottom, ${at(ditch.start, ditch.startLevel)} to ${at(ditch.end, ditch.endLevel)}: ${grades.join('; ')}.${
    ditch.low ? ` Low point inside the ditch at ${at(ditch.low.x, ditch.low.level)}.` : ''
  }`
}

/**
 * Every stretch's tooltip by id. Where the other side's ditch runs on the same line for part of the
 * way, only one of the two can be pointed at there, so each tells of both.
 */
export function ditchTips(ditches: readonly DitchStretch[], station: (chainage: number) => string) {
  const details = new Map(ditches.map((ditch) => [ditch.id, ditchDetail(ditch, station)]))
  const tips = new Map(ditches.map((ditch) => [ditch.id, [details.get(ditch.id)!]]))
  for (const ditch of ditches) {
    if (ditch.side !== 'left') continue
    const levels = new Map(ditch.points.map((p) => [p.x, p.design]))
    for (const other of ditches) {
      if (other.side !== 'right' || other.start > ditch.end || other.end < ditch.start) continue
      const shared = other.points.some(
        (p) => Math.abs((levels.get(p.x) ?? Number.POSITIVE_INFINITY) - p.design) <= DITCH_SIDES_MATCH_M,
      )
      if (!shared) continue
      tips.get(ditch.id)!.push(details.get(other.id)!)
      tips.get(other.id)!.push(details.get(ditch.id)!)
    }
  }
  return new Map([...tips].map(([id, lines]) => [id, lines.join('\n')]))
}
