/**
 * A reading carried between holes by inverse distance weighting (Shepard 1968, "A two-dimensional interpolation
 * function for irregularly-spaced data"): near holes count most, by the square of the distance. A hole on the far
 * side of a fault is not asked, so a surface steps there. Free of DOM access.
 */
export interface Reading {
  x: number
  y: number
  value: number
}
/** Lines nothing is carried across: x and y of one end, then the other. */
export type Barrier = readonly [number, number, number, number]

const MOST_READINGS = 12
/** Closer than this is the same place, in metres. */
const SAME_PLACE_M = 0.5

const side = (ax: number, ay: number, bx: number, by: number, x: number, y: number) =>
  (bx - ax) * (y - ay) - (by - ay) * (x - ax)

const crosses = ([ax, ay, bx, by]: Barrier, x0: number, y0: number, x1: number, y1: number) =>
  side(ax, ay, bx, by, x0, y0) > 0 !== side(ax, ay, bx, by, x1, y1) > 0 &&
  side(x0, y0, x1, y1, ax, ay) > 0 !== side(x0, y0, x1, y1, bx, by) > 0

/** Whether the straight way between two places meets a barrier. */
export type IsCut = (x0: number, y0: number, x1: number, y1: number) => boolean

const MOST_BOXES = 128

/** Barriers sorted into square boxes, so a way asks only about those in the boxes it passes. Null without any. */
export function barrierIndex(barriers: readonly Barrier[]): IsCut | null {
  if (!barriers.length) return null
  const ends = (axis: 0 | 1) => barriers.flatMap((barrier) => [barrier[axis], barrier[axis + 2]])
  const [xs, ys] = [ends(0), ends(1)]
  const least = (all: number[]) => all.reduce((a, b) => Math.min(a, b), Infinity)
  const most = (all: number[]) => all.reduce((a, b) => Math.max(a, b), -Infinity)
  const [west, low] = [least(xs), least(ys)]
  const size = Math.max(1, most(xs) - west, most(ys) - low) / MOST_BOXES
  const boxes = new Map<number, Barrier[]>()
  const place = (x: number, y: number) => y * (MOST_BOXES + 1) + x
  /** Every box a straight way passes: the columns it spans, and in each the rows. */
  const visit = (x0: number, y0: number, x1: number, y1: number, each: (box: number) => boolean) => {
    if (x0 > x1) [x0, y0, x1, y1] = [x1, y1, x0, y0]
    const from = Math.max(0, Math.floor((x0 - west) / size))
    const to = Math.min(MOST_BOXES, Math.floor((x1 - west) / size))
    for (let column = from; column <= to; column++) {
      const at = (x: number) => (x1 === x0 ? y0 : y0 + ((y1 - y0) * (Math.min(x1, Math.max(x0, x)) - x0)) / (x1 - x0))
      const [a, b] = x1 === x0 ? [y0, y1] : [at(west + column * size), at(west + (column + 1) * size)]
      const last = Math.min(MOST_BOXES, Math.floor((Math.max(a, b) - low) / size))
      for (let row = Math.max(0, Math.floor((Math.min(a, b) - low) / size)); row <= last; row++)
        if (each(place(column, row))) return true
    }
    return false
  }
  for (const barrier of barriers)
    visit(...barrier, (box) => {
      const held = boxes.get(box)
      if (held) held.push(barrier)
      else boxes.set(box, [barrier])
      return false
    })
  return (x0, y0, x1, y1) =>
    visit(x0, y0, x1, y1, (box) => boxes.get(box)?.some((barrier) => crosses(barrier, x0, y0, x1, y1)) ?? false)
}

/** The value at a place from the nearest readings within `reach`, or NaN with fewer than `least` of them. */
export function valueAt(
  readings: readonly Reading[],
  x: number,
  y: number,
  { reach = Infinity, isCut = null, least = 1 }: { reach?: number; isCut?: IsCut | null; least?: number } = {},
): number {
  const near: { away: number; reading: Reading }[] = []
  for (const reading of readings) {
    const away = (reading.x - x) ** 2 + (reading.y - y) ** 2
    if (away <= reach * reach) near.push({ away, reading })
  }
  near.sort((a, b) => a.away - b.away)
  let [total, weights, used] = [0, 0, 0]
  for (const { away, reading } of near) {
    if (used === MOST_READINGS) break
    if (isCut?.(x, y, reading.x, reading.y)) continue
    if (away < SAME_PLACE_M ** 2) return reading.value
    total += reading.value / away
    weights += 1 / away
    used++
  }
  return used >= least ? total / weights : NaN
}
