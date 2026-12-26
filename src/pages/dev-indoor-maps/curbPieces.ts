/**
 * The curbs along the roads and round the parking islands, as low solids on the ground the map draws.
 *
 * `campus-curbs.json` has each as the line where its face meets the road, measured from street photos and the aerial
 * photo (docs/indoor-maps.md, "Curbs"). It is loaded once the map is close enough to show one. No DOM.
 */
import type { StandingThing } from './standing'
import { keptColour, shade, type Piece, type RGB, type XY } from './solids'

export const curbKinds = ['raised', 'low', 'wall', 'block'] as const
export type CurbKind = (typeof curbKinds)[number]
export const curbPaints = ['yellow', 'red', 'white', 'blue'] as const
export type CurbPaint = (typeof curbPaints)[number]
export interface Curb {
  id: string
  /**
   * `low` is where it goes down for a crosswalk or a driveway. `wall` is the edge of a planter. `block` is one
   * concrete barrier, loose on the ground. */
  kind: CurbKind
  paint?: CurbPaint
  /** Metres over the road. */
  height: number
  /** The side of the line, on the way along it, that the curb and the walk behind it are on. A block has it in its middle. */
  high: 'left' | 'right'
  /** Metres across, of a block. */
  width?: number
  line: XY[]
}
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
/** How far a curb comes down beside a low stretch. */
const SLOPE = 0.7
/** Two ends as close as this are one curb going on. */
const MEETS = 0.3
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

const METRE_LAT = 111_300
const eastNorth = (from: XY, to: XY): XY => [
  (to[0] - from[0]) * METRE_LAT * Math.cos((from[1] * Math.PI) / 180),
  (to[1] - from[1]) * METRE_LAT,
]
const metres = (a: XY, b: XY) => Math.hypot(...eastNorth(a, b))
const between = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** The heights that the curbs beside a low stretch have at its two ends, where there are any. */
function heightsBeside(curb: Curb, others: readonly Curb[]) {
  if (curb.kind !== 'low') return [curb.height, curb.height]
  return [curb.line[0], curb.line[curb.line.length - 1]].map((end) => {
    const beside = others.filter(
      ({ kind, line }) => kind === 'raised' && [line[0], line[line.length - 1]].some((at) => metres(at, end) < MEETS),
    )
    return Math.max(curb.height, ...beside.map(({ height }) => height))
  })
}

interface Point {
  at: XY
  /** East and north for each metre from the line to the back of the curb. */
  out: XY
  height: number
}
/** Its points, close enough to follow the ground, with the way across at each. */
export function curbPoints(curb: Curb, others: readonly Curb[] = []): Point[] {
  const { line, height } = curb
  const length = line.slice(1).reduce((sum, at, i) => sum + metres(line[i], at), 0)
  const [first, last] = heightsBeside(curb, others)
  const slope = Math.min(SLOPE, length / 3)
  const marks = [...(first > height ? [slope] : []), ...(last > height ? [length - slope] : [])]
  const all: { at: XY; along: number }[] = [{ at: line[0], along: 0 }]
  let done = 0
  for (let i = 1; i < line.length; i++) {
    const long = metres(line[i - 1], line[i])
    if (!long) continue
    const parts = Math.ceil(long / CURB_STEP - 1e-6)
    const stops = Array.from({ length: parts }, (_, k) => ((k + 1) * long) / parts)
    for (const mark of marks) if (mark > done + 0.02 && mark < done + long - 0.02) stops.push(mark - done)
    for (const stop of stops.sort((a, b) => a - b))
      all.push({ at: stop === long ? line[i] : between(line[i - 1], line[i], stop / long), along: done + stop })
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
    const near = along < slope ? first : length - along < slope ? last : height
    const down = Math.min(along, length - along) / slope
    return {
      at,
      out: [(a[0] + b[0]) * share, (a[1] + b[1]) * share],
      height: near > height ? near + (height - near) * Math.min(1, down) : height,
    }
  })
}

/** One curb as pieces that each stand on the ground by themselves. */
export function curbThings(curb: Curb, look: CurbLook, dark: boolean, others: readonly Curb[] = []): StandingThing[] {
  const points = curbPoints(curb, others)
  const own = palette[look][dark ? 'dark' : 'light']
  const { top, face } = (curb.paint && own[curb.paint]) ?? own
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
        /** A corner by its point, its side and whether it is at the top. */
        type Corner = readonly [point: number, side: 'front' | 'back', up: boolean]
        const quad = (corners: readonly [Corner, Corner, Corner, Corner], colour: RGB, light: number) => {
          for (const k of [0, 1, 2, 0, 2, 3]) {
            const [i, side, up] = corners[k]
            const off = sides[side][up ? 1 : 0]
            const { out, height } = run[i]
            adds[i](out[0] * off, out[1] * off, up ? height : foot, colour, light)
          }
        }
        for (let i = 1; i < run.length; i++) {
          const j = i - 1
          const [x, y] = run[i].out
          const light = shade(-x, -y)
          quad([[j, 'front', false], [i, 'front', false], [i, 'front', true], [j, 'front', true]], face, light) // prettier-ignore
          quad([[j, 'front', true], [i, 'front', true], [i, 'back', true], [j, 'back', true]], top, 1) // prettier-ignore
          // Behind it the map's ground is as low as the road. In the top's colour that is no second line.
          quad([[j, 'back', true], [i, 'back', true], [i, 'back', false], [j, 'back', false]], curb.kind === 'block' ? face : top, 0.94) // prettier-ignore
        }
        for (const i of [...(begins ? [0] : []), ...(ends ? [run.length - 1] : [])])
          quad([[i, 'front', false], [i, 'back', false], [i, 'back', true], [i, 'front', true]], face, 1) // prettier-ignore
      },
    })
  }
  return things
}

/** Where a curb is, for the year that the ground beside it was there. */
export const curbMiddle = ({ line }: Curb): XY => line[Math.floor(line.length / 2)]
