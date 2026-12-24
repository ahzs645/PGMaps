/**
 * The street lights, outdoor stairs, ramps and shelters across campus, beside what `courtyard.ts` holds.
 *
 * `outdoor-pieces.json` has the places and `docs/indoor-maps.md` ("Street lights, stairs, ramps and shelters")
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
  shade,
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
/** A landing comes `after` so many steps. `from` and `to` are shares of the way along. */
type Landing = { after: number; from: number; to: number }
export const stairs = pieces.stairs as (Flight & { steps: number; landing?: Landing })[]
export const ramps = pieces.ramps as Flight[]

/** `toward` is the bearing the long side runs. */
type Shelter = {
  id: string
  at: XY
  toward: number
  length: number
  width: number
} & (
  | { kind: 'bike'; lockers?: true }
  /** Metres to the top of the roof: behind left, behind right, ahead right and ahead left. */
  | { kind: 'bus'; corners: [number, number, number, number] }
)
export const shelters = pieces.shelters as Shelter[]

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

/** The places whose ground these stand on: one for each light, five for each flight, then one for each shelter. */
const outdoorPlaces: readonly XY[] = [
  ...lights.map(({ at }) => at),
  ...flights.flatMap(along),
  ...shelters.map(({ at }) => at),
]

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

/** Each step or landing of a flight: where it starts and ends along the way, and the share of the climb it is at. */
export function treads({ steps, landing }: { steps: number; landing?: Landing }) {
  const run = (count: number, from: number, to: number, before: number) =>
    Array.from({ length: count }, (_, i) => ({
      from: from + ((to - from) * i) / count,
      to: from + ((to - from) * (i + 1)) / count,
      up: (before + i + 1) / steps,
    }))
  if (!landing) return run(steps, 0, 1, 0)
  const { after, from, to } = landing
  return [...run(after, 0, from, 0), { from, to, up: after / steps }, ...run(steps - after, to, 1, after)]
}

function flight(
  add: Piece,
  piece: Flight & { steps?: number; landing?: Landing },
  grounds: readonly number[],
  buried: number,
) {
  const end = eastNorth(piece.foot, piece.head)
  // The map's ground is too smooth to hold a few steps, and runs under the buildings beside a ramp.
  const rise = piece.rise ?? Math.max(grounds[SAMPLES - 1] - grounds[0], STEP * (piece.steps ?? 0))
  /** The ground over the foot. Beside a ramp it is level with the foot. */
  const land = (t: number) => {
    if (piece.rise) return 0
    const i = Math.min(SAMPLES - 2, Math.floor(t * (SAMPLES - 1)))
    return grounds[i] + (grounds[i + 1] - grounds[i]) * (t * (SAMPLES - 1) - i) - grounds[0]
  }
  // A ramp is one part, level with the foot at one end and the head at the other.
  const parts = piece.steps ? treads({ ...piece, steps: piece.steps }) : [{ from: 0, to: 1, up: 1 }]
  for (const [i, { from: a, to: b, up }] of parts.entries()) {
    // Just over the ground, which would otherwise show through.
    const [low, high] = [piece.steps ? rise * up : 0, rise * up]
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
  const under = (t: number) => parts.find(({ to }) => t < to) ?? parts[parts.length - 1]
  rail(add, piece, end, (t) => rise * (piece.steps ? under(t).up : t) + 0.05)
}

const TIMBER: RGB = [166, 92, 52]
const ROOF: RGB = [222, 224, 222]
const GLASS: RGB = [150, 186, 188]
const GREEN: RGB = [38, 118, 84]
const SHELL: RGB = [30, 98, 70]
const WHITE: RGB = [232, 240, 235]
const SMOKED: RGB = [118, 112, 106]

/** A shelter's own axes: metres along its long side, across it to the right, and up. */
const placed = (toward: number) => {
  const [s, c] = [Math.sin((toward * Math.PI) / 180), Math.cos((toward * Math.PI) / 180)]
  return (ahead: number, right: number, up: number): Vector => [ahead * s + right * c, ahead * c - right * s, up]
}

/** Timber and glass under a twisted roof, whose opposite corners are the high ones. */
function busShelter(add: Piece, shelter: Extract<Shelter, { kind: 'bus' }>, buried: number) {
  const { length, width, corners } = shelter
  const at = placed(shelter.toward)
  const top = (ahead: number, right: number) => {
    const [u, v] = [ahead / length + 0.5, right / width + 0.5]
    const [backLeft, backRight, frontRight, frontLeft] = corners
    return (1 - u) * ((1 - v) * backLeft + v * backRight) + u * ((1 - v) * frontLeft + v * frontRight)
  }
  const strips = 24
  for (let i = 0; i < strips; i++) {
    const ahead = ((i + 0.5) / strips - 0.5) * length
    const edge = (side: number, down: number) => at(ahead, (side * width) / 2, top(ahead, (side * width) / 2) - down)
    bar(add, edge(-1, 0), edge(1, 0), length / strips, 0.08, ROOF)
    bar(add, edge(-1, 0.08), edge(1, 0.08), length / strips, 0.24, TIMBER)
  }
  bar(add, at(-length / 2 + 0.6, 0, 0.12), at(length / 2 - 0.6, 0, 0.12), width - 1.2, 0.12 + buried, CONCRETE)
  // Walls stand in from the eaves. Glass to over head height, then boards up to the roof.
  const [far, out] = [length / 2 - 1.3, width / 2 - 1.2]
  const turns: [number, number][] = [
    [-far, -out],
    [far, -out],
    [far, out],
    [-far, out],
  ]
  for (const [i, a] of turns.entries()) {
    const b = turns[(i + 1) % turns.length]
    const bays = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.5)
    const spot = (k: number): [number, number] => [a[0] + ((b[0] - a[0]) * k) / bays, a[1] + ((b[1] - a[1]) * k) / bays]
    for (let k = 0; k < bays; k++) {
      const [from, to] = [spot(k), spot(k + 1)]
      upright(add, at(...from, 0), top(...from) - 0.3, 0.16, TIMBER)
      // Open at one bay on the side away from the road.
      const open = i === 2 && k === Math.floor(bays / 2)
      if (!open) bar(add, at(...from, 2.3), at(...to, 2.3), 0.04, 2.1, GLASS)
      const lid = Math.min(top(...from), top(...to)) - 0.3
      bar(add, at(...from, lid), at(...to, lid), 0.08, lid - 2.3, TIMBER)
    }
  }
}

function upright(add: Piece, [x, y]: Vector, top: number, wide: number, colour: RGB) {
  bar(add, [x - wide / 2, y, top], [x + wide / 2, y, top], wide, top, colour)
}

/** From the open side to the back, as shares of the width, and metres up. */
const hood = [
  [0.5, 2.2],
  [0.34, 2.22],
  [0.14, 2.12],
  [-0.1, 1.88],
  [-0.3, 1.52],
  [-0.43, 1.1],
  [-0.49, 0.7],
] as const
/** Metres along one bay of a bike shelter. */
const BAY = 2.8
/** Two bays of smoked panels on green ribs, high and open on the right, with lockers between them at some. */
function bikeShelter(add: Piece, { toward, length, width, lockers }: Extract<Shelter, { kind: 'bike' }>) {
  const at = placed(toward)
  for (const side of [-1, 1]) {
    const middle = (side * (length - BAY)) / 2
    const spot = (along: number, [r, h]: readonly [number, number]) => at(middle + along * BAY, r * width, h)
    for (let i = 1; i < hood.length; i++) {
      const [from, to] = [hood[i - 1], hood[i]]
      slab(add, [spot(-0.5, from), spot(0.5, from), spot(0.5, to), spot(-0.5, to)], SMOKED)
      for (const rib of [-0.5, -0.17, 0.17, 0.5]) bar(add, spot(rib, from), spot(rib, to), 0.07, 0.07, GREEN)
    }
    for (const edge of [hood[0], hood.at(-1)!]) bar(add, spot(-0.5, edge), spot(0.5, edge), 0.08, 0.1, GREEN)
    for (const end of [-0.5, 0.5]) {
      upright(add, spot(end, [0.48, 0]), 2.2, 0.08, GREEN)
      upright(add, spot(end, [-0.49, 0]), 0.75, 0.08, GREEN)
      for (const [back, up] of [
        [-0.44, 1.05],
        [-0.49, 0.2],
      ])
        bar(add, spot(end, [0.48, up]), spot(end, [back, up]), 0.05, 0.07, GREEN)
    }
  }
  if (lockers) locker(add, at, length - 2 * BAY - 0.15, 0.88 * width)
}

/** A steel box that bikes are locked in, doors at the front and back, with a bike in white on its long sides. */
function locker(add: Piece, at: ReturnType<typeof placed>, wide: number, deep: number) {
  bar(add, at(0, -deep / 2, 1.2), at(0, deep / 2, 1.2), wide, 1.2, GREEN)
  bar(add, at(0, -deep / 2 - 0.04, 1.27), at(0, deep / 2 + 0.04, 1.27), wide + 0.08, 0.08, SHELL)
  for (const side of [-1, 1]) {
    const line = (...points: (readonly [number, number])[]) => {
      for (let i = 1; i < points.length; i++) {
        const [[u, h], [v, j]] = [points[i - 1], points[i]]
        const [du, dh] = [v - u, j - h].map((d) => (d * 0.02) / Math.hypot(v - u, j - h))
        const spot = (along: number, up: number) => at(side * (wide / 2 + 0.01), along, up)
        slab(add, [spot(u + dh, h - du), spot(v + dh, j - du), spot(v - dh, j + du), spot(u - dh, h + du)], WHITE)
      }
    }
    for (const hub of [-0.42, 0.42])
      line(
        ...Array.from({ length: 13 }, (_, i): [number, number] => [
          hub + 0.28 * Math.cos((i * Math.PI) / 6),
          0.42 + 0.28 * Math.sin((i * Math.PI) / 6),
        ]),
      )
    line([-0.42, 0.42], [-0.02, 0.42], [0.3, 0.82], [-0.2, 0.82], [-0.42, 0.42])
    line([-0.02, 0.42], [-0.24, 0.94])
    line([-0.34, 0.94], [-0.14, 0.94])
    line([0.42, 0.42], [0.26, 0.98], [0.42, 0.98])
  }
}

/** One flat face, seen from both sides. */
function slab(add: Piece, [a, b, c, d]: Vector[], colour: RGB) {
  const [u, v] = [b, d].map((p) => p.map((value, i) => value - a[i]))
  const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const size = Math.hypot(...normal)
  const level = Math.abs(normal[2]) / size
  const light = level + (1 - level) * shade(normal[0] / size, normal[1] / size)
  for (const p of [a, b, c, a, c, d]) add(...p, colour, light)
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
    for (const shelter of shelters) {
      const add = start(shelter.at, grounds[next++])
      if (shelter.kind === 'bus') busShelter(add, shelter, buried)
      else bikeShelter(add, shelter)
    }
  })
}
