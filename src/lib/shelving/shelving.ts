/**
 * The one way to put a storage rack in a scene: posts, beams and shelves of steel, open all round, as sold for garages
 * and stock rooms (docs/shelving.md). The line it stands on, a place in front of it and its foot give its faces. No DOM
 * and no map: each scene draws the faces its own way.
 */
import { standOn, type Side, type Stand, type StandFace, type StandPoint } from '../standing'

export interface Rack extends Stand {
  /** Frames beside each other along the line, which share the posts between them. Without it, as many as fit best. */
  bays?: number
  /** Shelves over each other. */
  tiers?: number
  /** How high the top of each shelf is over the foot, from the lowest. Without it they are evenly apart. */
  levels?: readonly number[]
  depth?: number
  height?: number
  /** Wire that one sees through, or a board. */
  deck?: 'wire' | 'board'
  /** A slanting bar at both ends. */
  braces?: boolean
}
export type RackPart = 'frame' | 'deck'
export type RackFace = StandFace<RackPart>

/** The Gorilla Rack with five shelves is 72 inches wide, 24 deep and 84 high. */
export const RACK = { width: 1.829, depth: 0.61, height: 2.134, tiers: 5 } as const
/** How thick a post is, how high and thick a beam is, and how far the lowest shelf is over the floor. */
const [POST, BEAM, THICK, LOWEST] = [0.045, 0.085, 0.03, 0.13]
/** A post goes on over the top shelf. */
const OVER = 0.015
/** The wires of a shelf: how far apart and how wide. A plain one has fewer and wider ones. */
const WIRE = { apart: 0.05, wide: 0.006 }
const PLAIN = { apart: 0.15, wide: 0.02 }
const ROUND: readonly Side[] = ['front', 'back', 'start', 'end']
const FLAT: readonly Side[] = ['top', 'bottom']

/** How many frames it has beside each other. */
export const rackBays = ({ line: [a, b], bays }: Pick<Rack, 'line' | 'bays'>) =>
  bays ?? Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / RACK.width))

/** The heights of its shelves. */
export function rackLevels({
  levels,
  tiers = RACK.tiers,
  height = RACK.height,
}: Pick<Rack, 'levels' | 'tiers' | 'height'>) {
  if (levels) return levels
  const low = Math.min(LOWEST, height / 2)
  const rise = (height - OVER - low) / Math.max(1, tiers - 1)
  return Array.from({ length: tiers }, (_, i) => low + i * rise)
}

/** Its faces. `plain` is for many racks at once, or from far: fewer wires, and no braces. */
export function rackFaces(rack: Rack, plain = false): RackFace[] {
  const { deck = 'wire', braces = true } = rack
  const { depth, height } = { ...RACK, ...rack }
  const { length, at, block, faces, along, out } = standOn<RackPart>(rack, depth)
  const bays = rackBays(rack)
  const levels = rackLevels(rack)
  const pitch = (length - POST) / bays
  const posts = Array.from({ length: bays + 1 }, (_, i) => i * pitch)
  const rows = [
    [0, POST],
    [depth - POST, depth],
  ]
  for (const s of posts) for (const row of rows) block('frame', [s, s + POST], row, [0, height], [...ROUND, 'top'])
  for (const top of levels) {
    const beam = [Math.max(0, top - BEAM), top]
    for (const s of posts.slice(1)) {
      const from = s - pitch + POST
      for (const [d0, d1] of [
        [0, THICK],
        [depth - THICK, depth],
      ])
        block('frame', [from, s], [d0, d1], beam, ['front', 'back', ...FLAT])
      const inside = [from, s]
      if (deck === 'board') {
        block('deck', inside, [THICK, depth - THICK], [top - 0.012, top], FLAT)
        continue
      }
      const { apart, wide } = plain ? PLAIN : WIRE
      const count = Math.max(1, Math.round((s - from) / apart))
      for (let k = 0; k < count; k++) {
        const middle = from + ((k + 0.5) * (s - from)) / count
        block('deck', [middle - wide / 2, middle + wide / 2], [THICK, depth - THICK], [top - wide, top], FLAT)
      }
      // Three bars along it hold the wires.
      for (const part of [0.25, 0.5, 0.75])
        block('deck', inside, [part * depth - wide, part * depth + wide], [top - 2 * wide, top - wide], FLAT)
    }
    for (const s of posts)
      block('frame', [s + (POST - THICK) / 2, s + (POST + THICK) / 2], [POST, depth - POST], beam, [
        'start',
        'end',
        ...FLAT,
      ])
  }
  const middle = Math.floor(levels.length / 2)
  if (braces && !plain && middle > 0)
    for (const s of [posts[0], posts[bays]]) {
      const [low, high] = [levels[middle - 1], levels[middle]]
      const [d0, d1] = [POST, depth - POST]
      const strip = (e: number): StandPoint[] => [
        at(e, d1, low),
        at(e, d1, low + THICK),
        at(e, d0, high + THICK),
        at(e, d0, high),
      ]
      for (const [e, way] of [
        [s + POST / 2 - 0.004, -1],
        [s + POST / 2 + 0.004, 1],
      ])
        faces.push({ part: 'frame', corners: strip(e), normal: [way * along[0], way * along[1], 0] })
      // Its upper and lower edges, square to its slope.
      const run = Math.hypot(d1 - d0, high - low)
      const tilt = [(high - low) / run, (d1 - d0) / run]
      for (const [lift, way] of [
        [THICK, 1],
        [0, -1],
      ])
        faces.push({
          part: 'frame',
          corners: [
            at(s + POST / 2 - 0.004, d1, low + lift),
            at(s + POST / 2 + 0.004, d1, low + lift),
            at(s + POST / 2 + 0.004, d0, high + lift),
            at(s + POST / 2 - 0.004, d0, high + lift),
          ],
          normal: [way * tilt[0] * out[0], way * tilt[0] * out[1], way * tilt[1]],
        })
    }
  return faces
}
