/**
 * The terrace between the Dining Hall and Building 03, and the grass hill up to it from Campus Ring Road. The building's
 * model has the terrace as a plain block. This adds the planters on it, with the walk to the bench between them, the
 * railing on their edge, the louvres, and the wall over the door. The bench is in `outdoor-seats.json`, and the block
 * wall that holds the hill up along the car park stands on its own (`hillWall.ts`).
 * `dining-terrace.json` has the sizes and the hill's surface, and `docs/indoor-maps.md` says where they are from.
 */
import type { XY } from './walking'
import terrace from './dining-terrace.json'
import { withFaces, type Face, type Shell, type Spot } from './shellFaces'

const { corner, out, hill, gap } = terrace
/** The terrace's deck, in metres above Floor 1. */
const DECK = 4.4
/** Metres above the datum of Floor 1. */
const FLOOR = 760.9

/** Colours that `prepare-exterior.py` uses, which also tell `buildingMaterials.ts` what each part is. */
const WALL = 0x758c9c
const RAIL = 0x274654
const LOUVRE = 0x305465
const GRASS = 0xc3d3b2
/** Metres from the deck to the top of the planters' edge and to what grows in them. */
const KERB = 0.65
const SOIL = 0.5

/** A place in the drawing, metres east of the terrace's east wall and metres north of its south-east corner. */
export const terracePlace = (east: number, north: number): XY => [
  corner[0] + out[0] * east + out[1] * north,
  corner[1] + out[1] * east - out[0] * north,
]
/** Metres along the block wall beside the hill: `dining-hill-wall` in `outdoor-pieces.json`. */
const length = terrace.wall
const last = hill.rows.length - 1
/** The ground climbs inside the block wall. The drawn ground is over half a metre a cell, so it can't do it in one place. */
const CLIMB = 0.6

/**
 * The model's deck is this much higher than the real walk, whose end is level with the top of the hill. So the hill
 * is higher by as much at the terrace, and by less further out, down to nothing.
 */
const LIFT = 0.6
const OUT = 12
const lift = (east: number, north: number) =>
  LIFT * Math.max(0, 1 - east / OUT) * Math.min(1, Math.max(0, (hill.north + last - north) / 7))

/** The hill's height in metres above the datum, or undefined where the ground is as the survey has it. */
export function hillHeight(east: number, north: number): number | undefined {
  const edge = hill.rows[0].length - 1
  if (east < -0.3 || east > edge || north < hill.north || north > hill.north + last) return undefined
  const at = Math.max(0, east)
  const i = Math.min(edge - 1, Math.floor(at))
  const between = (row: readonly number[]) => row[i] + (row[i + 1] - row[i]) * (at - i)
  if (north < CLIMB && at < length) return hill.base + between(hill.foot) / 100
  const j = Math.min(last - 1, Math.floor(north - hill.north))
  const [a, b] = [between(hill.rows[j]), between(hill.rows[j + 1])]
  return hill.base + (a + (b - a) * (north - hill.north - j)) / 100 + lift(at, north)
}
/** The corners of what `hillHeight` covers. */
export const hillCorners = [
  [-0.3, hill.north],
  [hill.rows[0].length - 1, hill.north],
  [hill.rows[0].length - 1, hill.north + last],
  [-0.3, hill.north + last],
] as const

/** The car park along the terrace is level with Floor 1. The map's own ground climbs to the terrace there. */
export const yard: { corners: readonly (readonly [number, number])[]; height: number } = {
  corners: [
    [-15.6, -12],
    [0, -12],
    [0, 0.5],
    [-15.6, 0.5],
  ],
  height: FLOOR - 0.06,
}

const spot = (east: number, north: number, up: number): Spot => {
  const [x, z] = terracePlace(east, north)
  return [x, up, z]
}

/** A bar of oblong section from `a` to `b`, `wide` across and `high` down from its two ends. */
function bar(colour: number, a: Spot, b: Spot, wide: number, high: number): Face[] {
  const run = Math.hypot(b[0] - a[0], b[2] - a[2])
  const [x, z] = [((a[2] - b[2]) / run) * (wide / 2), ((b[0] - a[0]) / run) * (wide / 2)]
  const side = ([px, py, pz]: Spot, way: number, down: number): Spot => [px + way * x, py - down, pz + way * z]
  const face = (corners: Spot[]): Face => ({ colour, corners })
  return [
    ...[-1, 1].map((way) => face([side(a, way, high), side(b, way, high), side(b, way, 0), side(a, way, 0)])),
    ...[a, b].map((end) => face([side(end, -1, high), side(end, 1, high), side(end, 1, 0), side(end, -1, 0)])),
    face([side(a, -1, 0), side(b, -1, 0), side(b, 1, 0), side(a, 1, 0)]),
  ]
}

const between = (a: Spot, b: Spot, t: number) => a.map((v, i) => v + (b[i] - v) * t) as Spot
const raised = ([x, y, z]: Spot, up: number): Spot => [x, y + up, z]

/** Posts about `apart` metres from one another, a top rail and thinner bars under it, on a line from `a` to `b`. */
function railing(a: Spot, b: Spot, apart: number, height: number, bars: readonly number[]) {
  const run = Math.hypot(b[0] - a[0], b[2] - a[2])
  const count = Math.max(1, Math.round(run / apart))
  const post = 0.04 / run
  return [
    ...Array.from({ length: count + 1 }, (_, i) => {
      const t = post + (i / count) * (1 - 2 * post)
      return bar(RAIL, raised(between(a, b, t - post), height), raised(between(a, b, t + post), height), 0.08, height)
    }).flat(),
    ...bar(RAIL, raised(a, height), raised(b, height), 0.09, 0.06),
    ...bars.flatMap((up) => bar(RAIL, raised(a, up), raised(b, up), 0.03, 0.03)),
  ]
}

function faces(): Face[] {
  const all: Face[] = []
  const ends = terrace.railing as XY[]
  const middle: XY = [76, 91]
  const inner = ends.map(([x, z]): Spot => {
    const far = Math.hypot(middle[0] - x, middle[1] - z)
    return [x + ((middle[0] - x) / far) * 0.2, DECK + KERB, z + ((middle[1] - z) / far) * 0.2]
  })
  // The edge round the terrace with the railing on it, but for where the bench stands.
  const bars = [0.2, 0.4, 0.6, 0.8]
  const east = Math.hypot(ends[3][0] - ends[2][0], ends[3][1] - ends[2][1])
  for (let i = 1; i < inner.length; i++) {
    const [a, b] = [inner[i - 1], inner[i]]
    const parts = i === 3 ? [[0, gap[0] / east] as const, [gap[1] / east, 1] as const] : [[0, 1] as const]
    for (const [from, to] of parts) {
      const [near, far] = [between(a, b, from), between(a, b, to)]
      all.push(...bar(WALL, near, far, 0.3, KERB), ...railing(near, far, 1.6, 1, bars))
    }
  }
  for (const bed of terrace.beds as XY[][]) {
    const spots = bed.map(([e, n]) => spot(e, n, DECK + SOIL))
    all.push({ colour: GRASS, corners: spots })
    spots.forEach((from, i) => {
      if (bed[i][0] > -0.3 && bed[(i + 1) % 4][0] > -0.3) return
      all.push(...bar(WALL, raised(from, KERB - SOIL), raised(spots[(i + 1) % 4], KERB - SOIL), 0.25, KERB))
    })
  }

  // The louvres of the rooms under the terrace.
  for (const [from, to] of terrace.louvres) all.push(...bar(LOUVRE, spot(0, from, 3.25), spot(0, to, 3.25), 0.1, 1.1))
  const { vent, door } = terrace
  const [[ax, az], [bx, bz]] = [ends[1], ends[2]]
  const run = Math.hypot(bx - ax, bz - az)
  const [dx, dz] = [((bx - ax) / run) * (vent.wide / 2), ((bz - az) / run) * (vent.wide / 2)]
  all.push(
    ...bar(
      LOUVRE,
      [vent.at[0] - dx, vent.up[1], vent.at[1] - dz],
      [vent.at[0] + dx, vent.up[1], vent.at[1] + dz],
      0.1,
      vent.up[1] - vent.up[0],
    ),
  )
  // The door stands back in the wall, which goes on over it.
  const [from, to] = [door.from, door.to].map(([x, z]): Spot => [x, DECK - 0.02, z])
  all.push(...bar(WALL, from, to, 0.1, DECK - 0.02 - door.head))
  return all
}

/** The building with its terrace as it is. */
export const withTerrace = <T extends Shell>(shell: T): T => withFaces(shell, faces())
