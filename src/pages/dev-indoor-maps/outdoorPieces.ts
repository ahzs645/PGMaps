/**
 * The street lights, outdoor stairs, ramps, shelters and garden buildings across campus, beside what `courtyard.ts` holds.
 *
 * `outdoor-pieces.json` has the places and `docs/indoor-maps.md` ("Street lights, stairs, ramps and shelters")
 * says how they were found and how sure each kind is. Sizes are per kind, not per piece.
 */
import { drawSeats, seats } from './benches'
import { bridges } from './bridgeDecks'
import campusGround from './campus-ground.json'
import { ball, courtyardPieces, courtyardPlaces, LAMP_HEIGHT, lampPosts, lantern } from './courtyard'
import { arbour, bridge, rotaryPavilion, sculpture } from './gardenPieces'
import type { Dug } from './groundOver'
import { hillWall, type HillWall } from './hillWall'
import type { Frame } from './mapFloors'
import pieces from './outdoor-pieces.json'
import {
  bar,
  BEAM,
  CONCRETE,
  GLOBE,
  GREY,
  pieceVertices,
  placed,
  slab,
  STEEL,
  TIMBER,
  turned,
  upright,
  type Piece,
  type RGB,
  type Vector,
  type XY,
} from './solids'

const HEAD: RGB = [74, 80, 82]
/** How far a lamp's head reaches back along its arm, metres. */
const headLength = (arm: number) => Math.min(0.7, arm * 0.8)

/** Metres to the top. An arm is the distance from the pole to the end of its lamp. */
export const lightKinds = {
  road: { height: 10.7, arm: 0.95, heads: 1, pole: STEEL, pier: false },
  roadDouble: { height: 10.8, arm: 0.97, heads: 2, pole: STEEL, pier: false },
  /** Lot C's, taller than the roads'. */
  tall: { height: 12.6, arm: 0.95, heads: 1, pole: STEEL, pier: false },
  tallDouble: { height: 12.6, arm: 0.97, heads: 2, pole: STEEL, pier: false },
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

const rails = {
  ...{ brown: [84, 62, 50], blue: [38, 104, 190], teal: [31, 94, 104], grey: GREY, yellow: [222, 176, 32] },
  black: [44, 46, 48],
}
type Rail = keyof typeof rails

/** `toward` is the compass bearing of a light's arm. */
export const lights = pieces.lights as { kind: LightKind; at: XY; toward?: number }[]

/**
 * `rise` in metres where the ground does not show it. `sides` is for a rail on one side only, going up. `since` is the
 * year of one that is newer than the ground beside it. With `overRooms`, a floor's rooms lie under the ground there, so
 * an open floor does not draw it over them. `low` is the foot's height in metres over Floor 1, for a flight that goes down
 * below the ground round it, or stands beside one that does: the survey saw nothing there. It needs a `rise` too.
 * `loops` is for a rail of one round bar that runs on level past both ends and turns back under itself.
 */
type Flight = {
  id: string
  foot: XY
  head: XY
  width: number
  rise?: number
  rail?: Rail
  sides?: 'left' | 'right'
  since?: number
  overRooms?: boolean
  low?: number
  loops?: true
}
/** A landing comes `after` so many steps. `from` and `to` are shares of the way along. */
type Landing = { after: number; from: number; to: number }
export const stairs = pieces.stairs as (Flight & { steps: number; landing?: Landing | Landing[] })[]
export const ramps = pieces.ramps as Flight[]

/** `toward` is the bearing the long side runs. A bus shelter's front is on its left. */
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
  /** The botanical garden's way in: a roof as above, a lower one behind it and a deck ahead. */
  | { kind: 'pavilion'; corners: [number, number, number, number] }
  /** Plain walls under a flat or sloping roof. */
  | { kind: 'shed' | 'trailer'; corners: [number, number, number, number] }
  /** Eight sides, open under a peaked roof. `length` and `width` are across it. */
  | { kind: 'gazebo'; eave: number; height: number }
  /** The David Douglas garden's: two columns through a roof that is lowest over them, timbers over its walk, a tree. */
  | { kind: 'rotary' }
  | { kind: 'arbour' }
  | { kind: 'sculpture' }
)
export const shelters = pieces.shelters as Shelter[]
export const walls = pieces.walls as unknown as HillWall[]

const METRE_LAT = 111_300
const eastNorth = (from: XY, to: XY): [number, number] => [
  (to[0] - from[0]) * METRE_LAT * Math.cos((from[1] * Math.PI) / 180),
  (to[1] - from[1]) * METRE_LAT,
]

/** How many places along a flight are read from the ground: its foot, its head and between. */
const SAMPLES = 5
const BEYOND = 0.35
const along = ({ foot, head, steps }: Flight & { steps?: number }): XY[] =>
  Array.from({ length: SAMPLES }, (_, i) => {
    // The head of a flight of steps is read just past it, where the ground is level with its top step.
    const t = i / (SAMPLES - 1) + (steps && i === SAMPLES - 1 ? BEYOND / Math.hypot(...eastNorth(foot, head)) : 0)
    return [foot[0] + (head[0] - foot[0]) * t, foot[1] + (head[1] - foot[1]) * t]
  })
const flights = [...stairs, ...ramps]

/** Metres past the ends of a piece from where one still looks at it through the ground. */
const PAST = 8
/**
 * The ground round the pieces that go down into it on one side, by more than half a metre: an open floor draws them over
 * the map and has to know what of them the ground hides. A test finds one that is missing.
 */
export const dugIn: readonly Dug[] = [
  ...flights
    .filter(({ id }) => ['neyoh-passage', 'building-20-corner', 'building-03-dock-ramp'].includes(id))
    .map(({ foot, head }) => [foot, head]),
  ...bridges.filter(({ id }) => ['barber-bridge', 'waterfall-bridge'].includes(id)).map(({ from, to }) => [from, to]),
  ...walls.map(({ at, toward, tops }): [XY, XY] => {
    const [east, north] = placed(toward)(tops.at(-1)![0], 0, 0)
    return [at, [at[0] + east / (METRE_LAT * Math.cos((at[1] * Math.PI) / 180)), at[1] + north / METRE_LAT]]
  }),
].map(([from, to]) => ({
  at: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2],
  reach: Math.hypot(...eastNorth(from, to)) / 2 + PAST,
}))

/** Where each lamp shines from: its post, the place over the ground of the glass itself, and how high that is. */
export const lampGlasses: readonly { post: XY; at: XY; up: number }[] = [
  ...lampPosts.map((post) => ({ post, at: post, up: LAMP_HEIGHT - 0.24 })),
  ...lights.flatMap(({ kind, at: post, toward = 0 }) => {
    const { height, arm, heads } = lightKinds[kind]
    if (!heads) return [{ post, at: post, up: height - 0.24 }]
    return Array.from({ length: heads }, (_, i) => {
      const angle = ((90 - toward) * Math.PI) / 180 + (i * 2 * Math.PI) / heads
      const out = arm - headLength(arm) / 2
      const at: XY = [
        post[0] + (out * Math.cos(angle)) / (METRE_LAT * Math.cos((post[1] * Math.PI) / 180)),
        post[1] + (out * Math.sin(angle)) / METRE_LAT,
      ]
      return { post, at, up: height - 0.12 }
    })
  }),
]

/** Each light, flight of stairs, ramp and bench by its id, with where it stands. */
export const standingPieces: readonly { id: string; at: XY; since?: number }[] = [
  ...lights.map(({ at }, i) => ({ id: 'light-' + i, at })),
  ...flights.map(({ id, foot, since }) => ({ id, at: foot, since })),
  ...seats,
]

/**
 * The places whose ground these stand on: one for each light, five for each flight, one for each shelter, two for each
 * bridge and one in front of each wall.
 */
const outdoorPlaces: readonly XY[] = [
  ...lights.map(({ at }) => at),
  ...flights.flatMap(along),
  ...shelters.map(({ at }) => at),
  ...bridges.flatMap(({ from, to }) => [from, to]),
  ...walls.map(({ at }) => at),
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
    const lamp = headLength(arm)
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

/** Metres that a rail with loops runs on level past the steps. */
const LOOP = 0.3

/** A flight's rails, on the line of its steps or its slope. */
function rail(add: Piece, flight: Flight, end: [number, number], surface: (t: number) => number) {
  if (!flight.rail) return
  const run = Math.hypot(...end)
  const [c, s] = [end[0] / run, end[1] / run]
  const colour = rails[flight.rail] as unknown as RGB
  const posts = flight.loops ? 2 : Math.max(2, Math.ceil(run / 1.8) + 1)
  for (const side of [1, -1]) {
    if (flight.sides && (flight.sides === 'left') !== (side === 1)) continue
    const off = side * (flight.width / 2 - 0.05)
    const at = (t: number, up: number): Vector => [c * run * t - s * off, s * run * t + c * off, surface(t) + up]
    /** On past an end, level with it. */
    const past = (t: number, metres: number, up: number): Vector => {
      const [x, y, height] = at(t, up)
      return [x + c * metres, y + s * metres, height]
    }
    if (flight.loops)
      for (const [t, out] of [
        [0, -LOOP],
        [1, LOOP],
      ]) {
        const [high, low] = [0.95, 0.4]
        bar(add, past(t, 0, high), past(t, out, high), 0.05, 0.05, colour)
        bar(add, past(t, out - 0.025, high), past(t, out + 0.025, high), 0.05, high - low + 0.05, colour)
        bar(add, past(t, 0, low), past(t, out, low), 0.05, 0.05, colour)
      }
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
      for (const up of flight.loops ? [0.95] : [0.95, 0.5])
        bar(add, at((i - 1) / (posts - 1), up), at(t, up), 0.05, 0.05, colour)
    }
  }
}

const STEP = 0.15

/** Each step or landing of a flight: where it starts and ends along the way, and the share of the climb it is at. */
export function treads({ steps, landing = [] }: { steps: number; landing?: Landing | readonly Landing[] }) {
  const out: { from: number; to: number; up: number }[] = []
  const run = (upTo: number, from: number, to: number, before: number) => {
    for (let i = before; i < upTo; i++) {
      const at = (step: number) => from + ((to - from) * (step - before)) / (upTo - before)
      out.push({ from: at(i), to: at(i + 1), up: (i + 1) / steps })
    }
  }
  let [start, climbed] = [0, 0]
  for (const { after, from, to } of [landing].flat()) {
    run(after, start, from, climbed)
    out.push({ from, to, up: after / steps })
    ;[start, climbed] = [to, after]
  }
  run(steps, start, 1, climbed)
  return out
}

type AnyFlight = Flight & { steps?: number; landing?: Landing | Landing[] }

/** How a flight climbs: metres east and north to its head, metres up, and its steps or its one slope. */
function flightShape(piece: AnyFlight, grounds: readonly number[]) {
  const end = eastNorth(piece.foot, piece.head)
  // The map's ground is too smooth to hold a few steps, and runs under the buildings beside a ramp.
  const climb = grounds[SAMPLES - 1] - grounds[0]
  const steps = STEP * (piece.steps ?? 0)
  // Where the ground climbs nearly as much as the steps, the top one is level with it.
  const rise = piece.rise ?? (climb > 0.6 * steps ? climb : steps)
  // A ramp is one part, level with the foot at one end and the head at the other.
  const parts = piece.steps ? treads({ ...piece, steps: piece.steps }) : [{ from: 0, to: 1, up: 1 }]
  return { end, rise, parts }
}
/** What a flight is over its foot, just over the ground, which would otherwise show through. */
const OVER = 0.05

function flight(add: Piece, piece: AnyFlight, grounds: readonly number[], buried: number) {
  const { end, rise, parts } = flightShape(piece, grounds)
  /** The ground over the foot. Beside a ramp it is level with the foot. */
  const land = (t: number) => {
    if (piece.rise) return 0
    const i = Math.min(SAMPLES - 2, Math.floor(t * (SAMPLES - 1)))
    return grounds[i] + (grounds[i + 1] - grounds[i]) * (t * (SAMPLES - 1) - i) - grounds[0]
  }
  for (const [i, { from: a, to: b, up }] of parts.entries()) {
    const [low, high] = [piece.steps ? rise * up : 0, rise * up]
    // Alternate steps differ a little, so a flight still reads as steps from above.
    const stone = piece.steps && i % 2 ? (CONCRETE.map((c) => c - 16) as unknown as RGB) : CONCRETE
    bar(
      add,
      [end[0] * a, end[1] * a, low + OVER],
      [end[0] * b, end[1] * b, high + OVER],
      piece.width,
      high - Math.min(land(a), land(b)) + 0.05 + buried,
      stone,
    )
  }
  const under = (t: number) => parts.find(({ to }) => t < to) ?? parts[parts.length - 1]
  rail(add, piece, end, (t) => rise * (piece.steps ? under(t).up : t) + 0.05)
}

/** The height that a flight's foot stands at, over the sea. */
const footOf = (piece: AnyFlight, grounds: readonly number[]) =>
  piece.low === undefined ? grounds[0] : campusGround.floor1 + piece.low

/** The edges of every outdoor step and ramp, as lines of places with their heights over the sea. `grounds` is as for `standingVertices`. */
export function flightLines(grounds: readonly number[]): [lng: number, lat: number, height: number][][] {
  const first = courtyardPlaces.length + lights.length
  return flights.flatMap((piece: AnyFlight, i) => {
    const own = grounds.slice(first + i * SAMPLES, first + (i + 1) * SAMPLES)
    const { end, rise, parts } = flightShape(piece, own)
    const run = Math.hypot(...end)
    const base = footOf(piece, own) + OVER
    const at = (t: number, side: number, up: number): [number, number, number] => {
      const off = (side * piece.width) / 2 / run
      const [east, north] = [end[0] * t - end[1] * off, end[1] * t + end[0] * off]
      const { foot } = piece
      return [
        foot[0] + east / (METRE_LAT * Math.cos((foot[1] * Math.PI) / 180)),
        foot[1] + north / METRE_LAT,
        base + up,
      ]
    }
    const across = (t: number, up: number) => [at(t, -1, up), at(t, 1, up)]
    if (!piece.steps) return [[...across(0, 0), ...across(1, rise).reverse(), at(0, -1, 0)]]
    return [
      ...parts.map(({ from, up }) => across(from, rise * up)),
      ...[-1, 1].map((side) =>
        parts.flatMap(({ from, to, up }, k) => [
          at(from, side, rise * (parts[k - 1]?.up ?? 0)),
          at(from, side, rise * up),
          at(to, side, rise * up),
        ]),
      ),
    ]
  })
}

const PANEL: RGB = [216, 180, 132]
const EDGE: RGB = [92, 96, 98]
const ROOF: RGB = [222, 224, 222]
const GREEN: RGB = [38, 118, 84]
const SHELL: RGB = [30, 98, 70]
const WHITE: RGB = [232, 240, 235]
const SMOKED: RGB = [118, 112, 106]

/** The bus shelter's wood has a clear orange stain, brighter than other timber on the campus. */
const STAINED: RGB = [208, 114, 48]
/** Metres from one of its narrow boards to the next. */
const BOARD = 0.13
/** Metres in from a shelter's eaves to its walls, along and across. */
const EAVES = [1.3, 1.2]
/** Its glazing goes from the sill to the lintel, and boards from there to the roof. */
const [SILL, LINTEL] = [0.45, 2.85]
/** Metres across a doorway, and from it to the glazed screen inside, which people walk in beside. */
const [DOORWAY, SCREEN] = [1.6, 1.4]

/**
 * Timber under a twisted roof, whose opposite corners are the high ones. The left side is the front, on the road:
 * large clear panes, drawn as their frames with nothing between. The back is a solid wall with a bench. People come
 * in at the near end beside the front, and at the far end of the front.
 */
function busShelter(add: Piece, shelter: Extract<Shelter, { kind: 'bus' }>, buried: number) {
  const { length, width, corners } = shelter
  const at = placed(shelter.toward)
  const top = (ahead: number, right: number) => {
    const [u, v] = [ahead / length + 0.5, right / width + 0.5]
    const [backLeft, backRight, frontRight, frontLeft] = corners
    return (1 - u) * ((1 - v) * backLeft + v * backRight) + u * ((1 - v) * frontLeft + v * frontRight)
  }
  const strips = 24
  const under = (ahead: number, right: number, down: number) => at(ahead, right, top(ahead, right) - down)
  for (let i = 0; i < strips; i++) {
    const [from, to] = [i, i + 1].map((k) => (k / strips - 0.5) * length)
    for (const [down, colour] of [
      [0, ROOF],
      [0.1, STAINED],
    ] as const) {
      const [left, right] = [-width / 2, width / 2]
      slab(
        add,
        [under(from, left, down), under(to, left, down), under(to, right, down), under(from, right, down)],
        colour,
      )
    }
    if (i % 2) bar(add, under(from, -width / 2, 0.1), under(from, width / 2, 0.1), 0.09, 0.2, BEAM)
    for (const side of [-1, 1])
      bar(add, under(from, (side * width) / 2, -0.02), under(to, (side * width) / 2, -0.02), 0.06, 0.2, EDGE)
  }
  for (const side of [-1, 1]) {
    const end = (side * length) / 2
    bar(add, under(end, -width / 2, -0.02), under(end, width / 2, -0.02), 0.06, 0.2, EDGE)
  }
  bar(add, at(-length / 2 + 0.6, 0, 0.12), at(length / 2 - 0.6, 0, 0.12), width - 1.2, 0.12 + buried, CONCRETE)

  const [far, out] = [length / 2 - EAVES[0], width / 2 - EAVES[1]]
  type Spot = readonly [ahead: number, right: number]
  const post = (spot: Spot, wide = 0.2) => upright(add, at(...spot, 0), top(...spot) - 0.2, wide, STAINED)
  /** Boards with gaps from the lintel to the roof. */
  const boards = (a: Spot, b: Spot) => {
    const run = Math.hypot(b[0] - a[0], b[1] - a[1])
    const spot = (along: number): Spot => [a[0] + ((b[0] - a[0]) * along) / run, a[1] + ((b[1] - a[1]) * along) / run]
    /** `aside` of the wall's middle, so that the boards stand out from the gaps on both sides. */
    const fill = (from: Spot, to: Spot, colour: RGB, aside: number) => {
      const [ahead, right] = [((a[1] - b[1]) / run) * aside, ((b[0] - a[0]) / run) * aside]
      const corner = (s: Spot, up: number) => at(s[0] + ahead, s[1] + right, up)
      const [x, y] = [from, to].map((s) => top(...s) - 0.2)
      slab(add, [corner(from, LINTEL), corner(to, LINTEL), corner(to, y), corner(from, x)], colour)
    }
    fill(a, b, BEAM, 0)
    for (let along = 0; along < run - 0.01; along += BOARD)
      for (const aside of [-0.05, 0.05])
        fill(spot(along + 0.02), spot(Math.min(run, along + BOARD - 0.02)), STAINED, aside)
    bar(add, at(...a, LINTEL + 0.06), at(...b, LINTEL + 0.06), 0.16, 0.12, STAINED)
  }
  /** A sill, and thin posts between so many panes. */
  const glazed = (a: Spot, b: Spot, panes: number) => {
    bar(add, at(...a, SILL), at(...b, SILL), 0.18, SILL - 0.14, STAINED)
    for (let k = 1; k < panes; k++) {
      const [x, y] = [0, 1].map((i) => a[i] + ((b[i] - a[i]) * k) / panes)
      upright(add, at(x, y, 0), LINTEL, 0.09, STAINED)
    }
  }
  const [near, middle, door, end]: Spot[] = [-far, -far + 4.4, far - DOORWAY, far].map((ahead) => [ahead, -out])
  const beside: Spot = [-far, DOORWAY - out]
  const [backNear, backFar]: Spot[] = [
    [-far, out],
    [far, out],
  ]
  for (const spot of [near, middle, door, end, beside, backNear, backFar]) post(spot)
  // The front, then the near end from its doorway on, then the far end.
  glazed(near, middle, 3)
  glazed(middle, door, 2)
  glazed(beside, backNear, 3)
  glazed(end, backFar, 3)
  boards(near, end)
  boards(near, backNear)
  boards(end, backFar)
  // A beam under the roof along the front, out to the eaves.
  for (const side of [-out, out])
    bar(add, under(-length / 2 + 0.4, side, 0.1), under(length / 2 - 0.4, side, 0.1), 0.14, 0.3, STAINED)
  // The screens inside the doorways.
  for (const [a, b] of [
    [
      [-far + SCREEN, -out],
      [-far + SCREEN, DOORWAY - out],
    ],
    [
      [far - DOORWAY, SCREEN - out],
      [far, SCREEN - out],
    ],
  ] as [Spot, Spot][]) {
    glazed(a, b, 2)
    bar(add, at(...a, LINTEL + 0.06), at(...b, LINTEL + 0.06), 0.12, 0.12, STAINED)
    for (const spot of [a, b]) upright(add, at(...spot, 0), LINTEL + 0.06, 0.14, STAINED)
  }
  // The back: boards outside, light panels inside, and the bench along it.
  slab(add, [at(-far, out, 0.14), at(far, out, 0.14), under(far, out, 0.2), under(-far, out, 0.2)], STAINED)
  bar(add, at(-far + 0.1, out - 0.08, LINTEL), at(far - 0.1, out - 0.08, LINTEL), 0.05, LINTEL - 0.2, PANEL)
  bar(add, at(-far + 1.6, out - 0.45, 0.48), at(far - 1.6, out - 0.45, 0.48), 0.45, 0.14, PANEL)
  for (const ahead of [-far + 1.9, 0, far - 1.9])
    bar(add, at(ahead - 0.05, out - 0.45, 0.34), at(ahead + 0.05, out - 0.45, 0.34), 0.35, 0.34, BEAM)
}

const BOARDS: RGB = [84, 88, 90]
const DARK_ROOF: RGB = [92, 97, 100]
const DECK: RGB = [150, 122, 92]
const GAZEBO: RGB = [70, 92, 80]

type Roofed = Extract<Shelter, { corners: unknown }>

/** Four walls up to a roof, whose height is given at each corner in the order of `corners`. */
function cabin(
  add: Piece,
  at: ReturnType<typeof placed>,
  [back, ahead, left, right]: [back: number, ahead: number, left: number, right: number],
  corners: Roofed['corners'],
  buried: number,
  walls: RGB,
  roof: RGB,
) {
  const spots = [
    [back, left],
    [back, right],
    [ahead, right],
    [ahead, left],
  ] as const
  for (const [i, a] of spots.entries()) {
    const j = (i + 1) % 4
    const b = spots[j]
    slab(add, [at(...a, -buried), at(...b, -buried), at(...b, corners[j]), at(...a, corners[i])], walls)
  }
  slab(
    add,
    spots.map((spot, i) => at(...spot, corners[i])),
    roof,
  )
}

/** The rear two thirds are closed. The roof goes on over the deck, on two posts. */
function pavilion(add: Piece, { toward, length, width, corners }: Roofed, buried: number) {
  const at = placed(toward)
  const [far, out] = [length / 2, width / 2]
  const [backLeft, backRight, frontRight, frontLeft] = corners
  const top = 0.12
  const wall = far - 2
  // The walls stay just under the roof.
  const under = [backLeft, backRight, frontRight, frontLeft].map((h) => h - top) as Roofed['corners']
  cabin(add, at, [-far + 0.2, wall, -out + 0.2, out - 0.2], under, buried, BOARDS, DARK_ROOF)
  slab(
    add,
    [at(-far, -out, backLeft), at(-far, out, backRight), at(far, out, frontRight), at(far, -out, frontLeft)],
    DARK_ROOF,
  )
  cabin(add, at, [-far - 1.3, -far + 0.2, -out, out - 0.3], [3, 3, 3.2, 3.2], buried, BOARDS, DARK_ROOF)
  // Its roof reaches a little over the walls.
  const [near, wide] = [-far - 1.6, -out - 0.3]
  bar(add, at(near, wide, 3.1), at(near, out, 3.1), 0.04, 0.12, DARK_ROOF)
  for (const up of [0.02, 0.14]) {
    const [back, ahead] = [2.96 + up, 3.2 + up]
    slab(
      add,
      [at(near, wide, back), at(near, out, back), at(-far + 0.2, out, ahead), at(-far + 0.2, wide, ahead)],
      DARK_ROOF,
    )
  }
  // As high as the five steps up to it.
  const floor = 0.75
  bar(add, at(wall, 0, floor), at(far, 0, floor), width - 0.4, floor + buried, DECK)
  bar(add, at(far, 0, floor), at(far + 4.6, 0, floor), 3, floor + buried, DECK)
  for (const side of [-1, 1]) {
    const post = side < 0 ? frontLeft : frontRight
    upright(add, at(far - 0.2, side * (out - 0.2), 0), post - 0.05, 0.16, TIMBER)
    for (const up of [0.6, 1])
      bar(add, at(far, side * 1.45, floor + up), at(far + 4.6, side * 1.45, floor + up), 0.06, 0.06, TIMBER)
    for (const ahead of [far + 0.8, far + 2.7, far + 4.5])
      upright(add, at(ahead, side * 1.45, 0), floor + 1, 0.09, TIMBER)
  }
}

function gazebo(add: Piece, { toward, length, eave, height }: Extract<Shelter, { kind: 'gazebo' }>, buried: number) {
  const from = ((90 - toward) * Math.PI) / 180
  const radius = length / 2
  turned(
    add,
    [
      [radius, eave],
      [0, height],
    ],
    GAZEBO,
    8,
    from,
    from + 2 * Math.PI,
  )
  turned(
    add,
    [
      [radius, eave - 0.16],
      [radius, eave],
    ],
    ROOF,
    8,
    from,
    from + 2 * Math.PI,
  )
  for (let i = 0; i < 8; i++) {
    const angle = from + (i * Math.PI) / 4
    const [x, y] = [(radius - 0.35) * Math.cos(angle), (radius - 0.35) * Math.sin(angle)]
    bar(add, [x - 0.06, y, eave], [x + 0.06, y, eave], 0.12, eave + buried, ROOF)
  }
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

/** Every place whose ground is read, the courtyard's first and the benches' last. */
export const standingPlaces: readonly XY[] = [...courtyardPlaces, ...outdoorPlaces, ...seats.map(({ at }) => at)]

/** Everything that stands outdoors. `grounds` holds the height in metres under each of `standingPlaces`. */
export function standingVertices(
  frame: Pick<Frame, 'locate' | 'metre'>,
  dark: boolean,
  grounds: readonly number[],
  buried: number,
  /** Pieces to leave out, by id. */
  without?: ReadonlySet<string>,
) {
  return pieceVertices(frame, dark, (start) => {
    courtyardPieces(start, grounds, buried, without)
    let next = courtyardPlaces.length
    for (const [i, { kind, at, toward = 0 }] of lights.entries()) {
      const ground = grounds[next++]
      if (!without?.has('light-' + i)) light(start(at, ground), kind, toward, buried)
    }
    for (const piece of flights) {
      const own = grounds.slice(next, (next += SAMPLES))
      if (without?.has(piece.id) || (!buried && piece.overRooms)) continue
      flight(start(piece.foot, footOf(piece, own)), piece, own, buried)
    }
    for (const shelter of shelters) {
      const add = start(shelter.at, grounds[next++])
      if (without?.has(shelter.id)) continue
      if (shelter.kind === 'bus') busShelter(add, shelter, buried)
      else if (shelter.kind === 'bike') bikeShelter(add, shelter)
      else if (shelter.kind === 'pavilion') pavilion(add, shelter, buried)
      else if (shelter.kind === 'gazebo') gazebo(add, shelter, buried)
      else if (shelter.kind === 'rotary') rotaryPavilion(add, shelter, buried)
      else if (shelter.kind === 'arbour') arbour(add, shelter, buried)
      else if (shelter.kind === 'sculpture') sculpture(add, shelter, buried)
      else {
        const [far, out] = [shelter.length / 2, shelter.width / 2]
        const colours: [RGB, RGB] = shelter.kind === 'shed' ? [BOARDS, DARK_ROOF] : [ROOF, GREY]
        cabin(add, placed(shelter.toward), [-far, far, -out, out], shelter.corners, buried, ...colours)
      }
    }
    for (const piece of bridges) {
      const [near, far] = grounds.slice(next, (next += 2))
      if (!without?.has(piece.id))
        bridge(start(piece.from, near), piece, [...eastNorth(piece.from, piece.to), far - near], buried)
    }
    for (const piece of walls) {
      const ground = grounds[next++]
      if (!without?.has(piece.id)) hillWall(start(piece.at, ground), piece, buried)
    }
    drawSeats(start, grounds.slice(-seats.length), buried, without)
  })
}
