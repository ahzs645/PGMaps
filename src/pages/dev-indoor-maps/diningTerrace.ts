/**
 * The terrace between the Dining Hall and Building 03, and the grass hill up to it from Campus Ring Road. The
 * building's model has the terrace as a plain block, about a metre from where it stands. This moves the block, and
 * adds the planters on it, with the walk to the bench between them, the railing on its edge, the louvres, and the
 * wall over the door. The bench is in `outdoor-seats.json`, and the block wall that holds the hill up along the car
 * park stands on its own (`hillWall.ts`). `dining-terrace.json` has the sizes and the hill's surface, and
 * `docs/indoor-maps.md` says where they are from.
 */
import type { XY } from './walking'
import terrace from './dining-terrace.json'
import { withFaces, type Face, type Shell, type Spot } from './shellFaces'

const { corner, out, hill, gap } = terrace
/** The terrace's deck, in metres above Floor 1. */
const DECK = 4.4
/** Metres above the datum of Floor 1. */
const FLOOR = 760.9

/** The top of the terrace's outside wall, where the railing stands. */
const TOP = 4.45

/** Colours that `prepare-exterior.py` uses, which also tell `buildingMaterials.ts` what each part is. */
const WALL = 0x758c9c
const RAIL = 0x274654
const LOUVRE = 0x305465
const GRASS = 0xc3d3b2
const PAVING = 0xd5dedf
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

/**
 * The car park along the terrace is level with Floor 1. The map's own ground climbs to the terrace there, so this
 * goes in under it: past the door's recess, and far enough that the climb doesn't show before the wall.
 */
export const yard: { corners: readonly (readonly [number, number])[]; height: number } = {
  corners: [
    [-15.6, -12],
    [0, -12],
    [0, 2],
    [-15.6, 2],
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

/** The model with the walls and the deck of the terrace where they really are. */
export function movedTerrace<T extends Shell>(shell: T): T {
  const { moved, end } = terrace
  const count = shell.positions.length
  const positions = new Float32Array(count + 6)
  const colors = new Uint8Array(count + 6)
  positions.set(shell.positions)
  colors.set(shell.colors)
  const inside = (area: number[][], x: number, z: number) =>
    area.reduce((odd, [ax, az], i) => {
      const [bx, bz] = area[(i + 1) % area.length]
      return az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax) ? !odd : odd
    }, false)
  const ends = new Set<number>()
  for (let i = 0; i < count; i += 3) {
    const [x, y, z] = shell.positions.subarray(i, i + 3)
    if (y > DECK + 0.01 || x < 69 || x > 84 || z < 78 || z > 105) continue
    const by = moved.find(({ area }) => inside(area, x, z))?.by
    if (by) positions.set([x + by[0], y, z + by[1]], i)
    else if (Math.hypot(x - end.from[0], z - end.from[1]) < 0.02) ends.add(i / 3)
  }
  // The wall on the west now meets Building 03 further along. The corner there belongs to that building too, so only
  // what ends on the terrace takes the new place, at the foot and at the top.
  const indices = shell.indices.slice()
  for (const [k, y] of [0, DECK].entries()) {
    const own = count / 3 + k
    positions.set([end.to[0], y, end.to[1]], 3 * own)
    for (let i = 0; i < indices.length; i += 3) {
      const three = [...indices.subarray(i, i + 3)]
      const at = three.findIndex((v) => ends.has(v) && Math.abs(positions[3 * v + 1] - y) < 0.01)
      if (at < 0 || three.some((v) => positions[3 * v + 1] > DECK + 0.01)) continue
      if (!three.some((v) => positions[3 * v] < end.to[0] - 0.1)) continue
      colors.set(shell.colors.subarray(3 * three[at], 3 * three[at] + 3), 3 * own)
      indices[i + at] = own
    }
  }
  return { ...shell, positions, colors, indices }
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
  // The top of the outside wall, and the railing on it, but for where the bench stands.
  for (const [from, to] of terrace.top)
    all.push(...bar(WALL, spot(from[0], from[1], TOP), spot(to[0], to[1], TOP), 0.8, 0.15))
  const line = (terrace.railing as XY[]).map(([e, n]) => spot(e, n, TOP))
  const bars = [0.2, 0.4, 0.6, 0.8]
  const [, south, north] = terrace.railing
  const along = (n: number) => (n - south[1]) / (north[1] - south[1])
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]]
    const parts =
      i === 2
        ? [
            [0, along(gap[0])],
            [along(gap[1]), 1],
          ]
        : [[0, 1]]
    for (const [from, to] of parts) all.push(...railing(between(a, b, from), between(a, b, to), 1.6, 1, bars))
  }
  // The wall by Building 03 is as high as the planters and has no railing.
  const [first, last] = (terrace.parapet as XY[]).map(([e, n]) => spot(e, n, DECK + KERB))
  all.push(...bar(WALL, first, last, 0.4, KERB))
  for (const bed of terrace.beds as XY[][]) {
    const spots = bed.map(([e, n]) => spot(e, n, DECK + SOIL))
    all.push({ colour: GRASS, corners: spots })
    spots.forEach((from, i) =>
      all.push(...bar(WALL, raised(from, KERB - SOIL), raised(spots[(i + 1) % 4], KERB - SOIL), 0.25, KERB)),
    )
  }

  // The wall of Building 03 beside the moved block.
  const [[x, z], [u, v]] = [terrace.end.to, terrace.end.from]
  all.push({
    colour: WALL,
    corners: [
      [x, 0, z],
      [u, 0, v],
      [u, DECK, v],
      [x, DECK, z],
    ],
  })

  // The louvres of the rooms under the terrace.
  for (const [from, to] of terrace.louvres) all.push(...bar(LOUVRE, spot(0, from, 3.25), spot(0, to, 3.25), 0.1, 1.1))
  const { vent, door } = terrace
  const [dx, dz] = out.map((way) => way * (vent.wide / 2))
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
  const back = ([x, y, z]: Spot): Spot => [x + out[1] * door.back, y, z - out[0] * door.back]
  all.push({
    colour: PAVING,
    corners: [raised(from, 0.02), raised(to, 0.02), raised(back(to), 0.02), raised(back(from), 0.02)],
  })
  return all
}

/** The building with its terrace as it is. */
export const withTerrace = <T extends Shell>(shell: T): T => withFaces(movedTerrace(shell), faces())
