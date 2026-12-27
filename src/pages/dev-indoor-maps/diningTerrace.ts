/**
 * The terrace between the Dining Hall and Building 03, and the grass hill up to it from Campus Ring Road. The
 * building's model has the terrace as a plain block, about a metre from where it stands and level with the plaza. This
 * moves the block, brings its deck down to where it is, and adds the louvres and the wall over the door. The steps, the
 * ramp, the beds, the railings and the tops of the walls are the group `dining-terrace` of
 * `outside/student-services.json`. The bench is in `outdoor-seats.json`, and the block wall that holds the hill up along
 * the car park stands on its own (`hillWall.ts`). `dining-terrace.json` has the sizes and the hill's surface, and
 * `docs/indoor-maps.md` says where they are from.
 */
import type { XY } from './walking'
import terrace from './dining-terrace.json'
import { withFaces, type Face, type Shell, type Spot } from './shellFaces'
import { split, turned, type Point } from './shellSurfaces'

const { corner, out, hill } = terrace
/** The model's deck, in metres above Floor 1: the plaza's height. */
const DECK = 4.4
/** The terrace's, five steps under it. */
export const TERRACE = 3.6
/** Metres above the datum of Floor 1. */
const FLOOR = 760.9

/** Metres that the ground stays down past the terrace's edge: it is drawn by the half metre. */
const ROUND = 1

/** Colours that `prepare-exterior.py` uses, which also tell `buildingMaterials.ts` what each part is. */
const WALL = 0x758c9c
const LOUVRE = 0x305465
const PAVING = 0xd5dedf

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
 * The survey has the plaza and the terrace this much higher than they are drawn. So the hill is lower by as much at the
 * terrace, and by less further out, down to nothing.
 */
const LIFT = -0.17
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

/** The ground stays under the terrace, and under the walls round it where it could show at their foot. */
export const underTerrace = terrace.level.map(({ area, to }) => {
  const [easts, norths] = [0, 1].map((k) => area.map((corner) => corner[k]))
  const [west, east] = [Math.min(...easts) - ROUND, Math.min(0, Math.max(...easts) + ROUND)]
  const [south, north] = [Math.min(...norths) - ROUND, Math.max(...norths) + ROUND]
  return {
    corners: [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
    ] as const,
    height: FLOOR + to - 0.05,
  }
})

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

/** The deck cut along the terrace's edge, and what is inside brought down. It makes triangles, so it goes after what
 * knows them by their number. */
export function loweredTerrace<T extends Shell>(shell: T): T {
  const { positions: p, colors, indices, hidden = 0 } = shell
  const areas = terrace.level.map(({ area, to }) => {
    const ring = area.map(([east, north]) => terracePlace(east, north))
    const way = turned(ring)
    const planes = ring.map(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length]
      const run = Math.hypot(bx - ax, bz - az)
      return ([x, , z]: Point) => (way * ((bx - ax) * (z - az) - (bz - az) * (x - ax))) / run
    })
    return { planes, to }
  })
  const points: number[] = []
  const next: number[] = []
  const first = p.length / 3
  const put = (shape: Point[], height: number) => {
    const start = first + points.length / 3
    for (const [x, , z] of shape) points.push(x, height, z)
    for (let k = 1; k + 1 < shape.length; k++) next.push(start, start + k, start + k + 1)
  }
  const ends = [shell.common, shell.solidEnd, hidden]
  const after = [0, 0, 0]
  for (let i = 0; i < indices.length; i += 3) {
    const three = indices.subarray(i, i + 3)
    const spots = [...three].map((k): Point => [p[3 * k], p[3 * k + 1], p[3 * k + 2]])
    const colour = (colors[3 * three[0]] << 16) | (colors[3 * three[0] + 1] << 8) | colors[3 * three[0] + 2]
    const down: { shape: Point[]; to: number }[] = []
    let rest = [spots]
    if (colour === PAVING && spots.every(([, y]) => Math.abs(y - DECK) < 0.01))
      for (const { planes, to } of areas)
        rest = rest.flatMap((shape) => {
          const outer: Point[][] = []
          let inner = shape
          for (const plane of planes) {
            const [keep, far] = split(inner, plane)
            if (far.length > 2) outer.push(far)
            inner = keep
            if (inner.length < 3) return [shape]
          }
          down.push({ shape: inner, to })
          return outer
        })
    if (!down.length) next.push(...three)
    else {
      for (const shape of rest) put(shape, DECK)
      for (const { shape, to } of down) put(shape, to)
    }
    ends.forEach((end, k) => {
      if (i + 3 <= end) after[k] = next.length
    })
  }
  const positions = new Float32Array(p.length + points.length)
  positions.set(p)
  positions.set(points, p.length)
  const tints = new Uint8Array(positions.length)
  tints.set(colors)
  for (let i = p.length; i < tints.length; i += 3) tints.set([PAVING >> 16, (PAVING >> 8) & 255, PAVING & 255], i)
  return {
    ...shell,
    positions,
    colors: tints,
    indices: Uint32Array.from(next),
    common: after[0],
    solidEnd: after[1],
    ...(shell.hidden === undefined ? {} : { hidden: after[2] }),
  }
}

/** The model with the walls and the deck of the terrace where they really are on the plan. */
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

function faces(): Face[] {
  const all: Face[] = []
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
  const top = TERRACE - 0.02
  const [from, to] = [door.from, door.to].map(([x, z]): Spot => [x, top, z])
  all.push(...bar(WALL, from, to, 0.1, top - door.head))
  const back = ([x, y, z]: Spot): Spot => [x + out[1] * door.back, y, z - out[0] * door.back]
  all.push({
    colour: PAVING,
    corners: [from, to, back(to), back(from)].map(([x, , z]) => [x, TERRACE, z]),
  })
  return all
}

/** The building with its terrace as it is. */
export const withTerrace = <T extends Shell>(shell: T): T => withFaces(loweredTerrace(movedTerrace(shell)), faces())
