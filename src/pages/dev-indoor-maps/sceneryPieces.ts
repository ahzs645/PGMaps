/**
 * Plain scenery on and beside the campus: tall wooden poles, low metal boxes, pipe rails along walks, boulders, low
 * lights and hedges, as solids on the ground the map draws. They
 * are only there to look right. Nothing names them, the search does not find them, and no editor has them. Measured
 * from the 2024 lidar survey and the aerial photo of 2026 (docs/indoor-maps.md). No DOM.
 */
import raw from './campus-scenery.json'
import { BURIED } from './courtyard'
import { gardenThings, stoneThing, type Stone } from './gardenThings'
import { hillBlocksThing } from './hillWall'
import { walls } from './outdoorPieces'
import { bar, CONCRETE, keptColour, placed, slab, turned, upright, type RGB, type XY } from './solids'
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
  /** The first year of all that follows. */
  restSince: number
  rails: PipeRail[]
  stones: Stone[]
  /** Longitude, latitude and metres to its top. */
  bollards: RowPole[]
  hedges: { height: number; outline: XY[] }[]
  /** Rose bushes: longitude, latitude, metres across and metres up. Placed from photographs, to about a metre. */
  bushes: [lng: number, lat: number, across: number, high: number][]
  /** The first year of the red posts by a crosswalk. They may stand there in winter only. */
  redSince: number
  /** Longitude, latitude, metres to its top, and metres across its black foot: 0 for none. */
  redPosts: [...RowPole, foot: number][]
}
/** Posts with a pipe along their tops and one halfway down. */
export interface PipeRail {
  colour: 'brown'
  height: number
  line: XY[]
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

const METRE_LAT = 111_300
const eastNorth = (from: XY, to: XY): [number, number] => [
  (to[0] - from[0]) * METRE_LAT * Math.cos((from[1] * Math.PI) / 180),
  (to[1] - from[1]) * METRE_LAT,
]
const RAIL: Record<Look, RGB> = { simple: [150, 138, 128], real: [84, 62, 50] }
/** Metres from one post to the next, at most. */
const POSTS = 1.9
const PIPE = 0.05

export function railThing({ height, line }: PipeRail, look: Look): StandingThing {
  const posts = line.flatMap((to, i): XY[] => {
    if (!i) return [to]
    const from = line[i - 1]
    const steps = Math.ceil(Math.hypot(...eastNorth(from, to)) / POSTS)
    return Array.from({ length: steps }, (_, k) => {
      const share = (k + 1) / steps
      return [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share]
    })
  })
  return {
    places: posts,
    draw(start, grounds, buried) {
      posts.forEach((at, i) => {
        const add = start(at, grounds[i])
        upright(add, [0, 0, 0], height, PIPE, RAIL[look])
        if (buried) bar(add, [-PIPE / 2, 0, 0], [PIPE / 2, 0, 0], PIPE, BURIED, RAIL[look])
        const next = posts[i + 1]
        if (!next) return
        const [east, north] = eastNorth(at, next)
        const rise = grounds[i + 1] - grounds[i]
        for (const up of [height, height / 2]) bar(add, [0, 0, up], [east, north, rise + up], PIPE, PIPE, RAIL[look])
      })
    },
  }
}

export const bollardThing = ([lng, lat, height]: RowPole): StandingThing => ({
  places: [[lng, lat]],
  draw(start, [ground], buried) {
    const add = start([lng, lat], ground)
    const band = (low: number, high: number, colour: RGB) =>
      turned(
        add,
        [
          [0.09, low],
          [0.09, high],
          [0, high],
        ],
        colour,
        10,
      )
    band(buried ? -BURIED : 0, height - 0.2, [44, 46, 48])
    band(height - 0.2, height - 0.07, [226, 224, 210])
    band(height - 0.07, height, [44, 46, 48])
  },
})

/** A slim post of red plastic with two white bands. One in the road has a heavy black foot. */
export const redPostThing = ([lng, lat, height, foot]: (typeof scenery.redPosts)[number]): StandingThing => ({
  places: [[lng, lat]],
  draw(start, [ground], buried) {
    const add = start([lng, lat], ground)
    const [red, white]: RGB[] = [
      [206, 46, 48],
      [232, 230, 226],
    ]
    const part = (low: number, high: number, colour: RGB, reach = 0.05) =>
      turned(
        add,
        [
          [reach, low],
          [reach, high],
          [0, high],
        ],
        colour,
        10,
      )
    if (foot) part(0, 0.08, [44, 46, 48], foot / 2)
    part(buried ? -BURIED : 0, height - 0.3, red)
    part(height - 0.3, height - 0.22, white)
    part(height - 0.22, height - 0.16, red)
    part(height - 0.16, height - 0.08, white)
    part(height - 0.08, height, red)
  },
})

// The real greens stay as they are in the dark, where a dark colour turned round is a pale one.
const HEDGE: Record<Look, RGB> = { simple: [168, 192, 156], real: keptColour([62, 88, 58]) }
/** A clipped block of green, its top in a little from its foot. Each corner stands on its own ground. */
export const hedgeThing = ({ height, outline }: (typeof scenery.hedges)[number], look: Look): StandingThing => ({
  places: outline,
  draw(start, grounds, buried) {
    const middle: XY = [0, 1].map((axis) => outline.reduce((sum, p) => sum + p[axis], 0) / outline.length) as XY
    const level = grounds.reduce((sum, ground) => sum + ground, 0) / grounds.length
    const add = start(middle, level)
    const corners = outline.map((p, i) => [...eastNorth(middle, p), grounds[i] - level] as const)
    corners.forEach(([x, y, up], i) => {
      const [u, v, over] = corners[(i + 1) % corners.length]
      const foot = buried ? BURIED : 0
      const [a, b] = [
        [x * 0.94, y * 0.94, up + height],
        [u * 0.94, v * 0.94, over + height],
      ] as const
      slab(add, [[x, y, up - foot], [u, v, over - foot], b, a], HEDGE[look])
      slab(add, [[0, 0, height], a, b, b], HEDGE[look])
    })
  },
})

const BUSH: Record<Look, RGB> = { simple: [172, 196, 158], real: keptColour([84, 112, 66]) }
/** A loose round bush, widest below its middle. */
export const bushThing = ([lng, lat, across, high]: (typeof scenery.bushes)[number], look: Look): StandingThing => ({
  places: [[lng, lat]],
  draw(start, [ground], buried) {
    const wide = across / 2
    turned(
      start([lng, lat], ground),
      [
        [wide * 0.7, buried ? -BURIED : 0],
        [wide, high * 0.4],
        [wide * 0.75, high * 0.8],
        [0, high],
      ],
      BUSH[look],
      8,
    )
  },
})

/** All of it and what the gardens hold, or what was there in a past year. */
export function sceneryThings(look: Look, year = Infinity) {
  const { polesSince, poles, boxes, restSince, rails, stones, bollards, hedges, bushes, redSince, redPosts } = scenery
  return [
    ...(polesSince <= year ? poles.map((pole, i) => rowPoleThing(pole, armBearing(poles, i), look)) : []),
    ...boxes.filter(({ since }) => since <= year).map((box) => boxThing(box, look)),
    ...(restSince <= year
      ? [
          ...rails.map((rail) => railThing(rail, look)),
          ...stones.map((stone) => stoneThing(stone, look)),
          ...bollards.map(bollardThing),
          ...hedges.map((hedge) => hedgeThing(hedge, look)),
          ...bushes.map((bush) => bushThing(bush, look)),
        ]
      : []),
    ...(redSince <= year ? redPosts.map(redPostThing) : []),
    ...gardenThings(look, year),
    ...(look === 'real' ? walls.map(hillBlocksThing) : []),
  ]
}
