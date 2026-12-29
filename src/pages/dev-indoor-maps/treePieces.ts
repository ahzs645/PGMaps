/**
 * The campus's trees, standing where the LiDAR survey found their crowns (`campus-trees.json`, loaded when they are
 * asked for). Each has its own height and width. Its shape is a drawing of a conifer or a broadleaf. No DOM.
 */
import type { StandingThing } from './standing'
import { turned, type Ring, type RGB, type XY } from './solids'

/** Longitude, latitude, height and crown radius in metres, and what it is: 1 a conifer, 2 a broadleaf, 0 not known. */
export type Tree = readonly [lng: number, lat: number, height: number, radius: number, kind: number]
export interface CampusTrees {
  /** The year of the survey. */
  year: number
  trees: Tree[]
}
type Tone = 'simple' | 'real'

const BARK: Record<Tone, RGB> = { simple: [150, 158, 152], real: [104, 84, 66] }
/** Two or three greens for each, so that a row does not look stamped. */
const NEEDLES: Record<Tone, RGB[]> = {
  simple: [
    [136, 170, 154],
    [146, 178, 162],
    [128, 162, 148],
  ],
  real: [
    [58, 88, 62],
    [68, 98, 68],
    [50, 78, 58],
  ],
}
const LEAVES: Record<Tone, RGB[]> = {
  simple: [
    [168, 196, 164],
    [178, 204, 174],
    [158, 188, 158],
  ],
  real: [
    [104, 134, 74],
    [118, 146, 84],
    [92, 122, 68],
  ],
}

/** The same number between 0 and 1 for the same place every time. */
const chance = (lng: number, lat: number) => {
  const n = Math.sin(lng * 91_283.17 + lat * 47_911.73) * 43_758.5453
  return n - Math.floor(n)
}

export function treeThing([lng, lat, height, radius, kind]: Tree, tone: Tone): StandingThing {
  const own = chance(lng, lat)
  const conifer = kind === 1 || (kind === 0 && height > 5 * radius)
  const pick = (list: RGB[]) => list[Math.floor(own * list.length)]
  return {
    places: [[lng, lat] as XY],
    draw(start, [ground], buried) {
      const add = start([lng, lat], ground)
      const from = own * Math.PI
      const round = (profile: Ring[], colour: RGB, sides: number) =>
        turned(add, profile, colour, sides, from, from + 2 * Math.PI)
      const stem = Math.max(0.1, height * 0.014)
      const foot = conifer ? 0.12 * height : 0.28 * height
      round(
        [
          [stem, -buried],
          [stem, foot + 0.1 * height],
        ],
        BARK[tone],
        4,
      )
      if (conifer) {
        const colour = pick(NEEDLES[tone])
        const tiers = height > 9 ? 3 : 2
        // Each tier comes out a little over the one above it.
        for (let i = 0; i < tiers; i++) {
          const low = foot + ((height - foot) * i) / (tiers + 0.35)
          const high = i === tiers - 1 ? height : low + ((height - foot) / tiers) * 1.45
          const wide = radius * (1 - (0.72 * i) / tiers)
          round(
            [
              [0, low + wide * 0.12],
              [wide, low],
              [0, high],
            ],
            colour,
            6,
          )
        }
        return
      }
      const middle = foot + (height - foot) * 0.42
      round(
        [
          [0, foot],
          [radius * 0.72, foot + (middle - foot) * 0.35],
          [radius, middle],
          [radius * 0.7, middle + (height - middle) * 0.62],
          [0, height],
        ],
        pick(LEAVES[tone]),
        7,
      )
    },
  }
}
