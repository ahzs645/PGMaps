import { floorColours, RAISED_FLOOR, storeyElevation, type DisplayStorey, type Frame } from './mapFloors'
import outlines from './floor-outlines.json'
import raisedWalls from './raised-walls.json'

/**
 * What is round and under an open floor of the joined buildings. The ground is up to a storey above some floors, and a
 * floor is drawn over it, so without these it seems to float over the grass and slides against it as the map turns.
 * The sides go from the floor up to the ground outside: from inside they are the earth beside the floor, and from
 * outside they only hide what is behind the ground. `floor-outlines.json` has the lines, in decimetres of the main plan with the
 * inside on the left, and the shafts and wells that a floor's drawing leaves open. On Floor 1 it also has what lies under
 * a ramp or a floor that stands higher than the one beside it: from the side, the grass showed below them.
 */
interface Outlines {
  edges: number[][]
  /** Triangles. A seventh number is how far over the lowest slab of the storey the floor beside one is. Under the higher
   * floors it is below zero: the floor of a hall that goes down through them, where the exterior has none. */
  gaps: number[][]
  /** Where a floor ends at a hall that goes down through it, inside the building: x, z, x, z and how far down the hall's
   * floor is, with the hall on the left. A little inside it, in front of what hides the storey below from outside. */
  drops?: number[][]
  /** Wells dug beside a floor, each with its middle and how far off the ground still goes down to it. */
  wells?: number[][]
}
const floors = outlines as Record<string, Outlines>

/** A place beside the outline whose ground is asked for, and the ones on both sides of it. */
export interface EdgePoint {
  x: number
  z: number
  /** One metre outwards. */
  out: readonly [number, number]
  /** How far the floor there is over the rest of its storey, in metres. */
  up?: number
}
/** No longer than this between two readings of the ground, in metres. */
const APART = 1
/** The ground is read just outside the walls, which stand on the line. */
const OUTSIDE = 0.4
/** A floor's own slab. The sides start under it. */
const UNDER = 0.35
/** Lower than this, the ground is no side: a kerb, or a reading a little off. */
const LEAST = 0.25
/** What hides the floor from outside stands this far out, in front of the walls on the line. */
const CLEAR = 0.5
/** What hides the inside under the floor from outside is this far out from the line, so that it is over the side of a well there. */
const BEFORE = 0.05
/** As far under the floor as the deepest well goes. */
const DEEP = 4
/** The ground is not evened over a rise of this much. */
const STEP = 0.8

/** As far as the outside wall of a raised floor is from its line at most. */
const BESIDE = 0.7

/** The walls under it in metres, with the middle, the way and the length of each, worked out once for all the pieces. */
const raised = raisedWalls.map((wall) => {
  const [x, z, toX, toZ] = wall.map((v) => v / 1000)
  const [u, v] = [toX - x, toZ - z]
  return { x, z, u, v, run: Math.hypot(u, v), middle: [x + u / 2, z + v / 2] }
})

/** Whether a piece of the outline of Floor 1 is where that floor stands higher. */
function isRaised(ax: number, az: number, bx: number, bz: number) {
  const [x, z] = [(ax + bx) / 2, (az + bz) / 2]
  const long = Math.hypot(bx - ax, bz - az)
  return raised.some((wall) => {
    const { u, v, run, middle } = wall
    // Most walls are nowhere near. This is asked half a million times as the floor opens.
    if (Math.abs(x - middle[0]) > Math.abs(u) / 2 + BESIDE || Math.abs(z - middle[1]) > Math.abs(v) / 2 + BESIDE)
      return false
    if (Math.abs((bx - ax) * v - (bz - az) * u) > 0.2 * long * run) return false
    const t = Math.max(0, Math.min(1, ((x - wall.x) * u + (z - wall.z) * v) / run ** 2))
    return Math.hypot(x - wall.x - t * u, z - wall.z - t * v) < BESIDE
  })
}

const outlineOf = (storey: DisplayStorey): Outlines | undefined => floors[storey]

/** The outline in short pieces: each has a start and an end. */
export function edgePoints(storey: DisplayStorey): [EdgePoint, EdgePoint][] {
  return (outlineOf(storey)?.edges ?? []).flatMap((line) => {
    const pieces: [EdgePoint, EdgePoint][] = []
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [ax, az, bx, bz] = line.slice(i, i + 4).map((v) => v / 10)
      const long = Math.hypot(bx - ax, bz - az)
      const out = [(bz - az) / long, (ax - bx) / long] as const
      const count = Math.max(1, Math.round(long / APART))
      const at = (k: number): EdgePoint => ({ x: ax + ((bx - ax) * k) / count, z: az + ((bz - az) * k) / count, out })
      for (let k = 0; k < count; k++) {
        const [a, b] = [at(k), at(k + 1)]
        const up = storey === '1' && isRaised(a.x, a.z, b.x, b.z) ? RAISED_FLOOR : 0
        pieces.push(
          up
            ? [
                { ...a, up },
                { ...b, up },
              ]
            : [a, b],
        )
      }
    }
    return pieces
  })
}

/** Where to read the ground beside a point of the outline. */
export const beside = ({ x, z, out }: EdgePoint) => [x + out[0] * OUTSIDE, z + out[1] * OUTSIDE] as const

type Pieces = readonly (readonly [EdgePoint, EdgePoint])[]
/** The piece before this one ends where it starts. */
const joined = (pieces: Pieces, i: number) =>
  i > 0 && i < pieces.length && pieces[i - 1][1].x === pieces[i][0].x && pieces[i - 1][1].z === pieces[i][0].z

/** A point of the outline moved out, on a corner to where both sides meet. */
function clear(point: EdgePoint, next?: EdgePoint): readonly [number, number] {
  const [x, z] = next ? [point.out[0] + next.out[0], point.out[1] + next.out[1]] : point.out
  const far = next ? Math.max(0.5, 1 + point.out[0] * next.out[0] + point.out[1] * next.out[1]) : 1
  return [point.x + (x * CLEAR) / far, point.z + (z * CLEAR) / far]
}

/** Whether the ground beside a point goes down into a well, which has walls of its own. */
export const besideWell = (storey: DisplayStorey, { x, z }: EdgePoint) =>
  !!outlineOf(storey)?.wells?.some(([cx, cz, far]) => Math.hypot(x - cx / 10, z - cz / 10) < far / 10)

/** The readings that `lost` leaves out come from the nearest ones on both sides of them. */
function bridged(line: readonly number[], lost: readonly boolean[]) {
  return line.map((own, k) => {
    if (!lost[k]) return own
    const [from, to] = [lost.lastIndexOf(false, k), lost.indexOf(false, k)]
    if (from < 0 || to < 0) return line[Math.max(from, to)] ?? own
    return line[from] + ((line[to] - line[from]) * (k - from)) / (to - from)
  })
}

/** Even along a run of the outline: the map's ground goes up and down in steps at a wall's foot. */
export function evened(
  pieces: Pieces,
  ground: readonly (readonly [number, number])[],
  lost: (point: EdgePoint) => boolean = () => false,
): [number, number][] {
  const runs: number[][] = []
  // Where the ground beside one wall is a step over the ground beside the next, as at a retaining wall, each has a run
  // of its own and both end at the lower one. The higher one would stand up as a spike.
  const step = (i: number) => joined(pieces, i) && Math.abs(ground[i - 1][1] - ground[i][0]) >= STEP
  const goesOn = (i: number) => joined(pieces, i) && !step(i)
  pieces.forEach((_, i) => (goesOn(i) ? runs[runs.length - 1].push(i) : runs.push([i])))
  const out: [number, number][] = []
  for (const run of runs) {
    // Two readings at a corner, one beside each wall. The higher one holds.
    const read = [
      ground[run[0]][0],
      ...run.map((i, k) => (k + 1 < run.length ? Math.max(ground[i][1], ground[run[k + 1]][0]) : ground[i][1])),
    ]
    const line = bridged(read, [lost(pieces[run[0]][0]), ...run.map((i) => lost(pieces[i][1]))])
    const over = (from: readonly number[], take: (some: number[]) => number) =>
      from.map((h, k) => {
        // Not across a wall or a step in the ground.
        const some = from.slice(Math.max(0, k - 2), k + 3).filter((other) => Math.abs(other - h) < STEP)
        return take(some)
      })
    const high = over(line, (some) => Math.max(...some))
    const even = over(high, (some) => some.reduce((sum, h) => sum + h, 0) / some.length)
    const last = run[run.length - 1] + 1
    if (step(run[0])) even[0] = Math.min(even[0], ground[run[0] - 1][1])
    if (step(last)) even[run.length] = Math.min(even[run.length], ground[last][0])
    run.forEach((i, k) => (out[i] = [even[k], even[k + 1]]))
  }
  return out
}

const grey = (value: number, dark: boolean) =>
  [...floorColours(Uint8Array.of(value, value - 3, value - 9), dark)].map((c) => c / 255)

/** The edges of the higher gaps that no other one goes on from: x, z, x, z and how much higher. */
function freeEdges(gaps: readonly number[][]) {
  const edges = new Map<string, number[] | undefined>()
  for (const [ax, az, bx, bz, cx, cz, up = 0] of gaps) {
    if (up <= 0) continue
    for (const edge of [
      [ax, az, bx, bz],
      [bx, bz, cx, cz],
      [cx, cz, ax, az],
    ]) {
      const [x, z, toX, toZ] = edge
      const key = (x - toX || z - toZ) < 0 ? [...edge, up].join() : [toX, toZ, x, z, up].join()
      edges.set(key, edges.has(key) ? undefined : [...edge, up])
    }
  }
  return [...edges.values()].filter((edge) => edge !== undefined)
}

/**
 * Six numbers a corner, a place in the frame and a colour. The first `sides` corners are the sides, whose front faces
 * the floor or the hall. The ones after them, up to `hides`, are only there to hide the floor from outside: as many again a little
 * further out, and a strip down from the floor along the whole outline. What is in the shafts and wells showed under the
 * floor wherever the outside wall leaves an opening. The rest close the gaps. `ground` has the height beside the start
 * and the end of each piece.
 */
export function floorSurround(
  frame: Pick<Frame, 'put'>,
  storey: DisplayStorey,
  dark: boolean,
  pieces: Pieces,
  ground: readonly (readonly [number, number])[],
) {
  const level = storeyElevation(storey)
  const out: number[] = []
  const corner = (x: number, z: number, height: number, colour: readonly number[]) =>
    out.push(...frame.put(x, z, height), ...colour)
  const [low, high] = [grey(176, dark), grey(206, dark)]
  const side = (
    from: readonly [number, number],
    to: readonly [number, number],
    up: number,
    tops: readonly number[],
  ) => {
    const foot = level + up - UNDER
    corner(...from, foot, low)
    corner(...to, foot, low)
    corner(...to, tops[1], high)
    corner(...from, foot, low)
    corner(...to, tops[1], high)
    corner(...from, tops[0], high)
  }
  const shown = pieces.flatMap(([{ up = 0 }], i) =>
    Math.max(...ground[i]) > level + up + LEAST ? [{ i, up, tops: ground[i].map((h) => Math.max(h, level + up)) }] : [],
  )
  for (const { i, up, tops } of shown) {
    const [a, b] = pieces[i]
    side([a.x, a.z], [b.x, b.z], up, tops)
  }
  const upright = ([ax, az, bx, bz]: readonly number[], from: number, to: number) => {
    corner(ax / 10, az / 10, from, low)
    corner(bx / 10, bz / 10, from, low)
    corner(bx / 10, bz / 10, to, low)
    corner(ax / 10, az / 10, from, low)
    corner(bx / 10, bz / 10, to, low)
    corner(ax / 10, az / 10, to, low)
  }
  for (const edge of outlineOf(storey)?.drops ?? []) upright(edge, level - edge[4] / 10, level - 0.05)
  const sides = out.length / 6
  for (const { i, up, tops } of shown) {
    const [a, b] = pieces[i]
    side(
      clear(a, joined(pieces, i) ? pieces[i - 1][1] : undefined),
      clear(b, joined(pieces, i + 1) ? pieces[i + 1][0] : undefined),
      up,
      tops,
    )
  }
  for (const [a, b] of pieces) {
    const top = level + (a.up ?? 0) - 0.02
    const [from, to] = [a, b].map(({ x, z, out: [u, v] }) => [x + u * BEFORE, z + v * BEFORE] as const)
    corner(...from, level - DEEP, low)
    corner(...to, level - DEEP, low)
    corner(...to, top, low)
    corner(...from, level - DEEP, low)
    corner(...to, top, low)
    corner(...from, top, low)
  }
  const hides = out.length / 6
  const floor = grey(168, dark)
  const gaps = outlineOf(storey)?.gaps ?? []
  for (const gap of gaps)
    for (let i = 0; i < 6; i += 2) corner(gap[i] / 10, gap[i + 1] / 10, level + (gap[6] ?? 0) / 10 - UNDER, floor)
  // Where the higher ones end, a side down to the lower ones: from above, the grass showed between the two.
  // By the outline the walls close it, and there it would show from outside.
  const inner = ([ax, az, bx, bz]: number[]) => {
    const [x, z] = [(ax + bx) / 20, (az + bz) / 20]
    return !pieces.some(([a, b]) => Math.hypot((a.x + b.x) / 2 - x, (a.z + b.z) / 2 - z) < BESIDE + APART / 2)
  }
  for (const edge of freeEdges(gaps)) if (inner(edge)) upright(edge, level - UNDER, level + edge[4] / 10 - UNDER)
  return { vertices: Float32Array.from(out), sides, hides }
}
export type FloorSurround = ReturnType<typeof floorSurround>
