/**
 * The speed bumps across the roads: a low hump of asphalt with three yellow bars along it. Each is built from its own
 * mark, whose place is its middle and which faces along the road. They show with the curbs (docs/indoor-maps.md, "Speed
 * bumps"). No DOM.
 */
import type { CampusMark } from './campusMarks'
import type { CurbLook } from './curbPieces'
import { keptColour, type Piece, type RGB, type XY } from './solids'
import type { StandingThing } from './standing'

/** From one side of the road to the other, in metres, for one that nobody measured. */
export const BUMP_WIDTH = 8
/** Along the road. */
export const BUMP_LENGTH = 1.5
export const BUMP_HEIGHT = 0.04
/** Its edges are this far over the ground, which is a little higher or lower than what was read. */
const LIFT = 0.015
/** The road is not quite flat from side to side. */
const STEP = 1.8
/** Where each strip along it ends, from its middle, and whether that strip is one of the bars. */
const strips: readonly [end: number, painted: boolean][] = [
  [-0.56, false],
  [-0.34, true],
  [-0.11, false],
  [0.11, true],
  [0.34, false],
  [0.56, true],
  [BUMP_LENGTH / 2, false],
]

type Tones = readonly [asphalt: RGB, paint: RGB]
const tones = (asphalt: RGB, paint: RGB): Tones => [keptColour(asphalt), keptColour(paint)]
/** As the roads under them (`CampusRoads.tsx`). */
const palette: Record<CurbLook, Record<'light' | 'dark', Tones>> = {
  simple: { light: tones([214, 219, 224], [240, 214, 140]), dark: tones([57, 65, 75], [140, 122, 70]) },
  real: { light: tones([171, 174, 177], [228, 176, 62]), dark: tones([54, 56, 60], [160, 124, 46]) },
}

const METRE_LAT = 111_300
const beside = ([lng, lat]: XY, [east, north]: XY): XY => [
  lng + east / (METRE_LAT * Math.cos((lat * Math.PI) / 180)),
  lat + north / METRE_LAT,
]

export const isBump = (mark: CampusMark) => mark.kind === 'speed-bump' && mark.floor === 'outdoors'

const rise = (along: number) => LIFT + BUMP_HEIGHT * Math.cos((along / BUMP_LENGTH) * Math.PI)

export function bumpThing(
  { at, faces = 0, width = BUMP_WIDTH }: CampusMark,
  look: CurbLook,
  dark: boolean,
): StandingThing {
  const [s, c] = [Math.sin((faces * Math.PI) / 180), Math.cos((faces * Math.PI) / 180)]
  const count = Math.max(1, Math.round(width / STEP))
  /** Metres east and north of its middle, from metres to the right across the road and along it. */
  const off = (across: number, along: number): XY => [across * c + along * s, -across * s + along * c]
  const rows = Array.from({ length: count + 1 }, (_, i) => (i / count - 0.5) * width)
  const ends = [-BUMP_LENGTH / 2, BUMP_LENGTH / 2]
  const [asphalt, paint] = palette[look][dark ? 'dark' : 'light']
  // The ground at both of its long sides: the road goes up or down along it.
  const places = rows.flatMap((across) => ends.map((along) => beside(at, off(across, along))))
  return {
    places,
    draw(start, grounds, buried) {
      const adds: Piece[] = places.map((place, i) => start(place, grounds[i]))
      const corner = (row: number, along: number, colour: RGB, light: number, sunk = false) => {
        const [low, high] = [grounds[row * 2], grounds[row * 2 + 1]]
        const share = along / BUMP_LENGTH + 0.5
        const [x, y] = off(0, along - ends[0])
        const up = sunk ? -Math.min(0.2, buried) : rise(along)
        adds[row * 2](x, y, (high - low) * share + up, colour, light)
      }
      for (let i = 0; i < count; i++) {
        const quad = (from: number, to: number, colour: RGB, light: number, sunk: readonly [boolean, boolean]) => {
          corner(i, from, colour, light, sunk[0])
          corner(i + 1, from, colour, light, sunk[0])
          corner(i + 1, to, colour, light, sunk[1])
          corner(i, from, colour, light, sunk[0])
          corner(i + 1, to, colour, light, sunk[1])
          corner(i, to, colour, light, sunk[1])
        }
        let from = ends[0]
        for (const [to, painted] of strips) {
          quad(from, to, painted ? paint : asphalt, 1, [false, false])
          from = to
        }
        // Its edges, in the road's own colour, so that no line shows round it.
        quad(ends[0], ends[0], asphalt, 1, [true, false])
        quad(ends[1], ends[1], asphalt, 1, [false, true])
      }
    },
  }
}
