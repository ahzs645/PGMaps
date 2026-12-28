/**
 * The curbs along the roads and round the parking islands, as low solids on the ground the map draws.
 *
 * `campus-curbs.json` has each as the line where its face meets the road, measured from street photos and the aerial
 * photo (docs/indoor-maps.md, "Curbs"). It is loaded once the map is close enough to show one. No DOM.
 */
import type { StandingThing } from './standing'
import { keptColour, shade, type Piece, type RGB, type XY } from './solids'

export const curbKinds = ['raised', 'wall', 'block'] as const
export type CurbKind = (typeof curbKinds)[number]
export const curbPaints = ['yellow', 'red', 'white', 'blue'] as const
export type CurbPaint = (typeof curbPaints)[number]
export interface Curb {
  id: string
  /** `wall` is the edge of a planter. `block` is one concrete barrier, loose on the ground. */
  kind: CurbKind
  paint?: CurbPaint
  /** Metres over the road. */
  height: number
  /** What it is at its first and its last point instead, half way to a curb of another height that goes on there. */
  from?: number
  to?: number
  /** The side of the line, on the way along it, that the curb and the walk behind it are on. A block has it in its middle. */
  high: 'left' | 'right'
  /** Metres across, of a block. */
  width?: number
  line: XY[]
  /** Where it goes down for a crosswalk or a driveway, and where it ends in the ground. */
  dips?: CurbDip[]
  /** Metres across of the strip of pale concrete at its foot, on the road's side. */
  gutter?: number
}
/**
 * Metres along the line to where the slope begins, the lip begins, the lip ends and the slope ends, then the lip's
 * height. A dip at a joint is in both curbs, so its places can lie before the first point or past the last.
 * `behind` is how many metres the walk slopes behind it. The lip has the curb's paint only with `painted`.
 */
export type CurbDip = [
  start: number,
  lip: number,
  lipEnd: number,
  end: number,
  height: number,
  behind?: number,
  painted?: number,
]
export interface CampusCurbs {
  format: 'campus-curbs'
  curbs: Curb[]
}
export type CurbLook = 'simple' | 'real'

/** Across the top, in metres. */
export const CURB_WIDTH = 0.15
export const WALL_WIDTH = 0.25
/** A road barrier is wide at its foot and narrow at its top. One with a `width` of its own is a plain box. */
export const BLOCK_WIDTH = 0.6
const BLOCK_TOP = 0.25
/** The ground is smooth, so a point every so many metres is enough to follow it. */
export const CURB_STEP = 4
/** How far it takes to the height of the next one. */
const BLEND = 1
/** The edge along the top is taken off this much. */
const ROUND = 0.025
/** A slope longer than this has points between its ends, so that it begins and ends softly. */
const SOFT = 0.4
/** The foot goes this far into the ground, which is a little higher or lower than what was read at the points. */
const FOOT = 0.3
/** Points in one piece. Each waits for its own ground only, and that of a long curb arrives bit by bit. */
const RUN = 8

type Tones = { top: RGB; face: RGB }
const tones = (top: RGB, face: RGB): Tones => ({ top: keptColour(top), face: keptColour(face) })
/** The look and the theme each have their own, as the ground beside them does (`CampusRoads.tsx`). */
const palette: Record<CurbLook, Record<'light' | 'dark', Tones & Partial<Record<CurbPaint, Tones>>>> = {
  simple: {
    light: tones([255, 253, 248], [186, 183, 175]),
    dark: tones([139, 135, 125], [84, 88, 92]),
  },
  real: {
    light: {
      ...tones([222, 219, 211], [146, 145, 140]),
      yellow: tones([232, 192, 62], [186, 148, 40]),
      red: tones([190, 62, 52], [146, 44, 38]),
      white: tones([246, 246, 242], [184, 184, 180]),
      blue: tones([62, 112, 176], [44, 84, 138]),
    },
    dark: {
      ...tones([142, 139, 131], [82, 82, 79]),
      yellow: tones([176, 146, 52], [118, 96, 34]),
      red: tones([142, 54, 46], [96, 38, 34]),
      white: tones([176, 176, 172], [112, 112, 110]),
      blue: tones([58, 92, 138], [40, 64, 98]),
    },
  },
}

/** The rounded edge catches light between the face's and the top's. */
const mixed = ([r, g, b]: RGB, to: RGB): RGB => [(r + 2 * to[0]) / 3, (g + 2 * to[1]) / 3, (b + 2 * to[2]) / 3]

const METRE_LAT = 111_300
const eastNorth = (from: XY, to: XY): XY => [
  (to[0] - from[0]) * METRE_LAT * Math.cos((from[1] * Math.PI) / 180),
  (to[1] - from[1]) * METRE_LAT,
]
const metres = (a: XY, b: XY) => Math.hypot(...eastNorth(a, b))
const between = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

const soft = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
/** Its height so many metres along it. */
export function curbHeight({ height, from = height, to = height, dips = [] }: Curb, along: number, length: number) {
  const own =
    height + (from - height) * (1 - soft(along / BLEND)) + (to - height) * (1 - soft((length - along) / BLEND))
  return dips.reduce((low, [start, lip, lipEnd, end, down]) => {
    if (along < start || along > end) return low
    const up = along < lip ? 1 - soft((along - start) / (lip - start)) : along > lipEnd ? soft((along - lipEnd) / (end - lipEnd)) : 0 // prettier-ignore
    return Math.min(low, down + (Math.max(own, down) - down) * up)
  }, own)
}
/** Where its height begins or ends to change, and places on the way there. */
function curbMarks({ height, from = height, to = height, dips = [] }: Curb, length: number) {
  const slope = (a: number, b: number) =>
    b - a > SOFT ? [a, a + (b - a) * 0.3, a + (b - a) * 0.7, b] : b > a ? [a, b] : [a]
  return [
    ...(from === height ? [] : [BLEND]),
    ...(to === height ? [] : [length - BLEND]),
    ...dips.flatMap(([start, lip, lipEnd, end]) => [...slope(start, lip), ...slope(lipEnd, end)]),
  ]
}

interface Point {
  at: XY
  /** East and north for each metre from the line to the back of the curb. */
  out: XY
  height: number
  /** Metres along the curb. */
  along: number
}
/** Its points, close enough to follow the ground, with the way across at each. */
export function curbPoints(curb: Curb): Point[] {
  const { line } = curb
  const length = line.slice(1).reduce((sum, at, i) => sum + metres(line[i], at), 0)
  const marks = curbMarks(curb, length)
  const all: { at: XY; along: number }[] = [{ at: line[0], along: 0 }]
  let done = 0
  for (let i = 1; i < line.length; i++) {
    const long = metres(line[i - 1], line[i])
    if (!long) continue
    const own = marks.filter((mark) => mark > done + 0.02 && mark < done + long - 0.02).map((mark) => mark - done)
    let from = 0
    for (const stop of [...own.sort((a, b) => a - b), long]) {
      if (stop - from < 0.02) continue
      const parts = Math.ceil((stop - from) / CURB_STEP - 1e-6)
      for (let k = 1; k <= parts; k++) {
        const to = from + ((stop - from) * k) / parts
        const last = stop === long && k === parts
        all.push({ at: last ? line[i] : between(line[i - 1], line[i], to / long), along: done + to })
      }
      from = stop
    }
    done += long
  }
  const closed = line.length > 3 && metres(line[0], line[line.length - 1]) < 0.02
  const side = curb.high === 'left' ? 1 : -1
  const ways = all.slice(1).map(({ at }, i) => {
    const [east, north] = eastNorth(all[i].at, at)
    const long = Math.hypot(east, north)
    return [(-north / long) * side, (east / long) * side] as XY
  })
  return all.map(({ at, along }, i) => {
    const a = ways[i - 1] ?? (closed ? ways[ways.length - 1] : ways[0])
    const b = ways[i] ?? (closed ? ways[0] : ways[ways.length - 1])
    // Half way round the corner, and longer there, so that the curb keeps its width. Not without end at a sharp one.
    const share = 1 / Math.max(0.5, 1 + a[0] * b[0] + a[1] * b[1])
    return {
      at,
      out: [(a[0] + b[0]) * share, (a[1] + b[1]) * share],
      height: curbHeight(curb, along, length),
      along,
    }
  })
}

/** One curb as pieces that each stand on the ground by themselves. */
export function curbThings(curb: Curb, look: CurbLook, dark: boolean): StandingThing[] {
  const points = curbPoints(curb)
  const own = palette[look][dark ? 'dark' : 'light']
  const coat = (curb.paint && own[curb.paint]) ?? own
  const bare = (curb.dips ?? []).filter(([, , , , , , painted]) => !painted)
  const round = curb.kind === 'raised' ? ROUND : 0
  const across = curb.kind === 'wall' ? WALL_WIDTH : CURB_WIDTH
  const wide = curb.width ?? BLOCK_WIDTH
  const narrow = curb.width ?? BLOCK_TOP
  /** Where its front and its back are, at the foot and at the top. */
  const sides =
    curb.kind === 'block'
      ? { front: [-wide / 2, -narrow / 2], back: [wide / 2, narrow / 2] }
      : { front: [0, 0], back: [across, across] }
  const things: StandingThing[] = []
  for (let from = 0; from < points.length - 1; from += RUN) {
    const run = points.slice(from, from + RUN + 1)
    const [begins, ends] = [!from, from + RUN >= points.length - 1]
    things.push({
      places: run.map(({ at }) => at),
      draw(start, grounds, buried) {
        const foot = -Math.min(FOOT, buried)
        const adds: Piece[] = run.map(({ at }, i) => start(at, grounds[i]))
        /** A corner by its point, its side and where it is: at the foot, under the round of the edge, or on top. */
        type Corner = readonly [point: number, side: 'front' | 'back', up: 'foot' | 'edge' | 'top']
        const quad = (corners: readonly [Corner, Corner, Corner, Corner], colour: RGB, light: number) => {
          for (const k of [0, 1, 2, 0, 2, 3]) {
            const [i, side, up] = corners[k]
            const { out, height } = run[i]
            const less = side === 'front' ? Math.min(round, height / 2) : 0
            const off = sides[side][up === 'foot' ? 0 : 1] + (up === 'top' ? less : 0)
            const high = up === 'foot' ? foot : up === 'edge' ? height - less : height
            adds[i](out[0] * off, out[1] * off, high, colour, light)
          }
        }
        for (let i = 1; i < run.length; i++) {
          const j = i - 1
          const [x, y] = run[i].out
          const light = shade(-x, -y)
          const middle = (run[i].along + run[j].along) / 2
          const { top, face } = bare.some(([, lip, lipEnd]) => middle > lip && middle < lipEnd) ? own : coat
          quad([[j, 'front', 'foot'], [i, 'front', 'foot'], [i, 'front', 'edge'], [j, 'front', 'edge']], face, light) // prettier-ignore
          if (round) quad([[j, 'front', 'edge'], [i, 'front', 'edge'], [i, 'front', 'top'], [j, 'front', 'top']], mixed(face, top), 1) // prettier-ignore
          quad([[j, 'front', 'top'], [i, 'front', 'top'], [i, 'back', 'top'], [j, 'back', 'top']], top, 1) // prettier-ignore
          // Behind it the map's ground is as low as the road. In the top's colour that is no second line.
          quad([[j, 'back', 'top'], [i, 'back', 'top'], [i, 'back', 'foot'], [j, 'back', 'foot']], curb.kind === 'block' ? face : top, 0.94) // prettier-ignore
        }
        // One that ends in the ground has no end to see.
        for (const i of [...(begins ? [0] : []), ...(ends ? [run.length - 1] : [])])
          if (run[i].height > 0.01)
            quad([[i, 'front', 'foot'], [i, 'back', 'foot'], [i, 'back', 'top'], [i, 'front', 'edge']], coat.face, 1) // prettier-ignore
      },
    })
  }
  return things
}

/** Where a curb is, for the year that the ground beside it was there. */
export const curbMiddle = ({ line }: Curb): XY => line[Math.floor(line.length / 2)]
