/**
 * The fire hydrants as solids, each built from its own mark, so moving one in the editor moves what stands there. They
 * always show, as the street lights and the flagpoles do (docs/indoor-maps.md, "Curbs and fire hydrants").
 */
import { isHydrantPaint, type CampusMark, type HydrantPaint } from './campusMarks'
import { BURIED } from './courtyard'
import { bar, keptColour, turned, type Piece, type RGB, type Ring } from './solids'
import type { StandingThing } from './standing'

/** The thin stick that shows where one is under the snow. */
export const STICK_HEIGHT = 1.5
/** To the top of the nut, in metres, for one that nobody measured. */
export const HYDRANT_HEIGHT = 0.75

const CREAM = keptColour([232, 222, 170])
const RED = keptColour([186, 44, 38])
const YELLOW = keptColour([232, 184, 32])
const METAL = keptColour([128, 130, 130])
/** The barrel, then its bonnet and the caps of its outlets. */
const paints: Record<HydrantPaint, readonly [RGB, RGB]> = {
  cream: [CREAM, RED],
  red: [RED, RED],
  yellow: [YELLOW, YELLOW],
  'yellow-red': [YELLOW, RED],
}

// All as for one of the usual height, in metres from the middle of its foot.
const barrel: Ring[] = [
  [0.15, 0.05],
  [0.095, 0.06],
  [0.095, 0.5],
]
const bonnet: Ring[] = [
  [0, 0.49],
  [0.13, 0.49],
  [0.13, 0.54],
  [0.105, 0.56],
  [0.095, 0.62],
  [0.05, 0.68],
  [0, 0.69],
]
const nut: Ring[] = [
  [0.025, 0.67],
  [0.025, HYDRANT_HEIGHT],
  [0, HYDRANT_HEIGHT],
]
/** An outlet's cap from the barrel out, and its middle's height. */
const cap = (wide: number, reach: number): Ring[] => [
  [wide * 0.8, 0.06],
  [wide * 0.8, reach - 0.06],
  [wide, reach - 0.06],
  [wide, reach - 0.015],
  [0.02, reach - 0.01],
  [0.02, reach + 0.02],
  [0, reach + 0.02],
]
const outlets = [
  // The large one in front, for the pumper, and one on each side for a hose.
  { turn: 0, up: 0.36, shape: cap(0.08, 0.19) },
  { turn: 90, up: 0.42, shape: cap(0.055, 0.18) },
  { turn: 270, up: 0.42, shape: cap(0.055, 0.18) },
]

export const isHydrant = (mark: CampusMark) => mark.kind === 'hydrant' && mark.floor === 'outdoors'

export const hydrantThing = ({ at, faces = 0, paint, height = HYDRANT_HEIGHT }: CampusMark): StandingThing => ({
  places: [at],
  draw(start, [ground], buried) {
    const own = start(at, ground)
    const size = height / HYDRANT_HEIGHT
    const add: Piece = (x, y, up, colour, light) => own(x * size, y * size, up * size, colour, light)
    const [body, caps] = paints[isHydrantPaint(paint) ? paint : 'cream']
    const base: Ring[] = [
      [0.15, buried ? -BURIED / size : 0],
      [0.15, 0.05],
      [0, 0.05],
    ]
    turned(add, base, body, 10)
    turned(add, barrel, body, 10)
    turned(add, bonnet, caps, 10)
    turned(add, nut, METAL, 5)
    // Fixed behind the bonnet.
    const [s, c] = [Math.sin((faces * Math.PI) / 180), Math.cos((faces * Math.PI) / 180)]
    const [east, north] = [-0.13 * size * s, -0.13 * size * c]
    bar(
      own,
      [east - 0.0125, north, STICK_HEIGHT],
      [east + 0.0125, north, STICK_HEIGHT],
      0.025,
      STICK_HEIGHT - 0.45 * size,
      YELLOW,
    )
    for (const { turn, up: middle, shape } of outlets) {
      const [s, c] = [Math.sin(((faces + turn) * Math.PI) / 180), Math.cos(((faces + turn) * Math.PI) / 180)]
      // The same turned shape, lying on its side: what was up points out of the barrel.
      const lying: Piece = (x, y, out, colour, light) =>
        add(out * s + x * c, out * c - x * s, middle + y, colour, light)
      turned(lying, shape, caps, 8)
    }
  },
})
