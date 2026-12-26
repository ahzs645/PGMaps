/**
 * Plain scenery beside the campus: tall wooden poles and low metal boxes, as solids on the ground the map draws. They
 * are only there to look right. Nothing names them, the search does not find them, and no editor has them. Measured
 * from the 2024 lidar survey and the aerial photo of 2026 (docs/indoor-maps.md). No DOM.
 */
import raw from './campus-scenery.json'
import { BURIED } from './courtyard'
import { bar, CONCRETE, placed, turned, type RGB, type XY } from './solids'
import type { StandingThing } from './standing'

type Look = 'simple' | 'real'
/** Longitude, latitude and metres to its top. They are in order along the row. */
export type RowPole = readonly [lng: number, lat: number, height: number]
export interface SceneryBox {
  at: XY
  /** Metres across, along and up. */
  size: [number, number, number]
  /** Which way "across" goes, in degrees clockwise from north. */
  turn: number
  colour: 'grey' | 'white' | 'green'
  /** The first year it was there, from the aerial photos. */
  since: number
}
export const scenery = raw as unknown as {
  format: 'campus-scenery'
  polesSince: number
  poles: RowPole[]
  boxes: SceneryBox[]
}

const WOOD: Record<Look, RGB> = { simple: [172, 168, 160], real: [122, 100, 80] }
const paints: Record<Look, Record<SceneryBox['colour'], RGB>> = {
  simple: { grey: [196, 200, 200], white: [214, 217, 217], green: [168, 194, 184] },
  real: { grey: [176, 180, 180], white: [226, 228, 226], green: [96, 148, 128] },
}
/** The arm near the top, in metres. */
const ARM = 2.4
const ARM_DOWN = 0.6
/** A box stands on a slab that shows this much round it. */
const RIM = 0.15

/** The bearing of the arm, square to the row. At a bend it is halfway. */
export function armBearing(poles: readonly RowPole[], i: number) {
  const [from, to] = [poles[Math.max(0, i - 1)], poles[Math.min(poles.length - 1, i + 1)]]
  const east = (to[0] - from[0]) * Math.cos((from[1] * Math.PI) / 180)
  return (Math.atan2(east, to[1] - from[1]) * 180) / Math.PI + 90
}

export const rowPoleThing = ([lng, lat, height]: RowPole, bearing: number, look: Look): StandingThing => ({
  places: [[lng, lat]],
  draw(start, [ground], buried) {
    const add = start([lng, lat], ground)
    turned(
      add,
      [
        [0.18, buried ? -BURIED : 0],
        [0.12, height],
        [0, height],
      ],
      WOOD[look],
      8,
    )
    const at = placed(bearing)
    const up = height - ARM_DOWN
    bar(add, at(-ARM / 2, 0, up), at(ARM / 2, 0, up), 0.12, 0.14, WOOD[look])
  },
})

export const boxThing = ({ at, size: [across, along, high], turn, colour }: SceneryBox, look: Look): StandingThing => ({
  places: [at],
  draw(start, [ground], buried) {
    const add = start(at, ground)
    const to = placed(turn)
    const foot = 0.12
    bar(
      add,
      to(-across / 2 - RIM, 0, foot),
      to(across / 2 + RIM, 0, foot),
      along + 2 * RIM,
      foot + (buried ? BURIED : 0),
      CONCRETE,
    )
    bar(add, to(-across / 2, 0, high), to(across / 2, 0, high), along, high - foot, paints[look][colour])
  },
})

/** All of it, or what was there in a past year. */
export function sceneryThings(look: Look, year = Infinity) {
  const { polesSince, poles, boxes } = scenery
  return [
    ...(polesSince <= year ? poles.map((pole, i) => rowPoleThing(pole, armBearing(poles, i), look)) : []),
    ...boxes.filter(({ since }) => since <= year).map((box) => boxThing(box, look)),
  ]
}
