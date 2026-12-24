/**
 * The street lights, outdoor stairs and ramps across campus, beside what `courtyard.ts` holds.
 *
 * `outdoor-pieces.json` has the places and `docs/indoor-maps.md` ("Street lights, stairs and ramps")
 * says how they were found and how sure each kind is. Sizes are per kind, not per piece.
 */
import { ball, courtyardPieces, courtyardPlaces, lantern } from './courtyard'
import type { Frame } from './mapFloors'
import pieces from './outdoor-pieces.json'
import {
  bar,
  CONCRETE,
  GLOBE,
  pieceVertices,
  STEEL,
  turned,
  type Piece,
  type RGB,
  type Vector,
  type XY,
} from './solids'

const GREY: RGB = [148, 154, 156]
const HEAD: RGB = [74, 80, 82]

/** Metres to the top. An arm is the distance from the pole to the end of its lamp. */
export const lightKinds = {
  road: { height: 10.7, arm: 0.95, heads: 1, pole: STEEL, pier: false },
  roadDouble: { height: 10.8, arm: 0.97, heads: 2, pole: STEEL, pier: false },
  lot: { height: 10, arm: 0.95, heads: 1, pole: GREY, pier: true },
  lotDouble: { height: 10.8, arm: 0.97, heads: 2, pole: GREY, pier: true },
  /** The tall ones over Lots A and B. */
  mast: { height: 18, arm: 1.3, heads: 4, pole: STEEL, pier: true },
  /** Lab Parking's. */
  lab: { height: 8, arm: 1.15, heads: 1, pole: STEEL, pier: false },
  /** The curved ones on University Way. */
  davit: { height: 10.5, arm: 2.6, heads: 1, pole: GREY, pier: false },
  short: { height: 5.7, arm: 0.8, heads: 1, pole: GREY, pier: false },
  path: { height: 3.6, arm: 0.35, heads: 1, pole: STEEL, pier: false },
  trail: { height: 5.4, arm: 0.9, heads: 1, pole: STEEL, pier: false },
  /** A plain white ball on a post, round Building 10. */
  globe: { height: 5.6, arm: 0, heads: 0, pole: STEEL, pier: false },
  /** The courtyard's kind. */
  lantern: { height: 5.6, arm: 0, heads: 0, pole: STEEL, pier: false },
} as const
export type LightKind = keyof typeof lightKinds

const rails = { brown: [84, 62, 50], blue: [38, 104, 190], teal: [31, 94, 104], grey: GREY, yellow: [222, 176, 32] }
type Rail = keyof typeof rails

/** `toward` is the compass bearing of a light's arm. */
export const lights = pieces.lights as { kind: LightKind; at: XY; toward?: number }[]

/** `rise` in metres where the ground does not show it. `sides` is for a rail on one side only, going up. */
type Flight = { id: string; foot: XY; head: XY; width: number; rise?: number; rail?: Rail; sides?: 'left' | 'right' }
export const stairs = pieces.stairs as (Flight & { steps: number })[]
export const ramps = pieces.ramps as Flight[]

const METRE_LAT = 111_300
const eastNorth = (from: XY, to: XY): [number, number] => [
  (to[0] - from[0]) * METRE_LAT * Math.cos((from[1] * Math.PI) / 180),
  (to[1] - from[1]) * METRE_LAT,
]

/** How many places along a flight are read from the ground: its foot, its head and between. */
const SAMPLES = 5
const along = ({ foot, head }: Flight): XY[] =>
  Array.from({ length: SAMPLES }, (_, i) => {
    const t = i / (SAMPLES - 1)
    return [foot[0] + (head[0] - foot[0]) * t, foot[1] + (head[1] - foot[1]) * t]
  })
const flights = [...stairs, ...ramps]

/** The places whose ground these stand on: one for each light, then five for each flight. */
const outdoorPlaces: readonly XY[] = [...lights.map(({ at }) => at), ...flights.flatMap(along)]

function light(add: Piece, kind: LightKind, toward: number, buried: number) {
  const { arm, heads, pole, pier } = lightKinds[kind]
  let { height }: { height: number } = lightKinds[kind]
  if (kind === 'lantern') return lantern(add, buried, height, 8)
  const foot = pier ? 0.9 : 0
  if (pier)
    turned(
      add,
      [
        [0.3, -buried],
        [0.3, foot],
        [0, foot],
      ],
      CONCRETE,
      8,
    )
  // The curve of a davit starts below its lamp.
  if (kind === 'globe') {
    turned(add, ball(height), GLOBE, 8)
    height -= 0.4
  }
  const bend = kind === 'davit' ? 1.6 : 0
  const radius = kind === 'mast' ? 0.16 : height < 6 ? 0.07 : 0.085
  turned(
    add,
    [
      [radius, pier ? foot : -buried],
      [radius * 0.8, height - bend],
      [0, height - bend],
    ],
    pole,
    6,
  )
  for (let i = 0; i < heads; i++) {
    const angle = ((90 - toward) * Math.PI) / 180 + (i * 2 * Math.PI) / heads
    const out = (metres: number, up: number): Vector => [metres * Math.cos(angle), metres * Math.sin(angle), up]
    const lamp = Math.min(0.7, arm * 0.8)
    if (bend) {
      const curve = Array.from({ length: 5 }, (_, k) => {
        const turn = (Math.PI * k) / 8
        return out((arm - lamp) * (1 - Math.cos(turn)), height - bend + bend * Math.sin(turn))
      })
      for (let k = 1; k < curve.length; k++) bar(add, curve[k - 1], curve[k], 0.1, 0.1, pole)
    } else bar(add, out(0, height - 0.02), out(arm - lamp, height), 0.07, 0.07, pole)
    bar(add, out(arm - lamp, height), out(arm, height + 0.04), kind === 'path' ? 0.28 : 0.32, 0.12, HEAD)
    // The glass underneath.
    bar(add, out(arm - lamp + 0.08, height - 0.12), out(arm - 0.08, height - 0.09), 0.2, 0.03, GLOBE)
  }
}

/** A flight's rails, on the line of its steps or its slope. */
function rail(add: Piece, flight: Flight, end: [number, number], surface: (t: number) => number) {
  if (!flight.rail) return
  const run = Math.hypot(...end)
  const [c, s] = [end[0] / run, end[1] / run]
  const colour = rails[flight.rail] as unknown as RGB
  const posts = Math.max(2, Math.ceil(run / 1.8) + 1)
  for (const side of [1, -1]) {
    if (flight.sides && (flight.sides === 'left') !== (side === 1)) continue
    const off = side * (flight.width / 2 - 0.05)
    const at = (t: number, up: number): Vector => [c * run * t - s * off, s * run * t + c * off, surface(t) + up]
    for (let i = 0; i < posts; i++) {
      const t = i / (posts - 1)
      const top = at(t, 0.92)
      bar(
        add,
        [top[0] - c * 0.025, top[1] - s * 0.025, top[2]],
        [top[0] + c * 0.025, top[1] + s * 0.025, top[2]],
        0.05,
        0.95,
        colour,
      )
      if (!i) continue
      for (const up of [0.95, 0.5]) bar(add, at((i - 1) / (posts - 1), up), at(t, up), 0.05, 0.05, colour)
    }
  }
}

const STEP = 0.15

function flight(add: Piece, piece: Flight & { steps?: number }, grounds: readonly number[], buried: number) {
  const end = eastNorth(piece.foot, piece.head)
  // The map's ground is too smooth to hold a few steps, and runs under the buildings beside a ramp.
  const rise = piece.rise ?? Math.max(grounds[SAMPLES - 1] - grounds[0], STEP * (piece.steps ?? 0))
  /** The ground over the foot. Beside a ramp it is level with the foot. */
  const land = (t: number) => {
    if (piece.rise) return 0
    const i = Math.min(SAMPLES - 2, Math.floor(t * (SAMPLES - 1)))
    return grounds[i] + (grounds[i + 1] - grounds[i]) * (t * (SAMPLES - 1) - i) - grounds[0]
  }
  const surface = (t: number) => rise * t
  const parts = piece.steps ?? 1
  for (let i = 0; i < parts; i++) {
    const [a, b] = [i / parts, (i + 1) / parts]
    // Just over the ground, which would otherwise show through.
    const [low, high] = piece.steps ? [surface(b), surface(b)] : [surface(a), surface(b)]
    // Alternate steps differ a little, so a flight still reads as steps from above.
    const stone = piece.steps && i % 2 ? (CONCRETE.map((c) => c - 16) as unknown as RGB) : CONCRETE
    bar(
      add,
      [end[0] * a, end[1] * a, low + 0.05],
      [end[0] * b, end[1] * b, high + 0.05],
      piece.width,
      high - Math.min(land(a), land(b)) + 0.05 + buried,
      stone,
    )
  }
  rail(add, piece, end, (t) => surface(piece.steps ? Math.min(1, (Math.floor(t * parts) + 1) / parts) : t) + 0.05)
}

/** Every place whose ground is read, the courtyard's first. */
export const standingPlaces: readonly XY[] = [...courtyardPlaces, ...outdoorPlaces]

/** Everything that stands outdoors. `grounds` holds the height in metres under each of `standingPlaces`. */
export function standingVertices(
  frame: Pick<Frame, 'locate' | 'metre'>,
  dark: boolean,
  grounds: readonly number[],
  buried: number,
) {
  return pieceVertices(frame, dark, (start) => {
    courtyardPieces(start, grounds, buried)
    let next = courtyardPlaces.length
    for (const { kind, at, toward = 0 } of lights) light(start(at, grounds[next++]), kind, toward, buried)
    for (const piece of flights) {
      const own = grounds.slice(next, (next += SAMPLES))
      flight(start(piece.foot, own[0]), piece, own, buried)
    }
  })
}
