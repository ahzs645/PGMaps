/**
 * The stairs between the floors of the main buildings, from the steps in their drawings. The network that directions use
 * has only a few of them. A flight counts when the upper floor's drawing has all of its steps down to the lower floor.
 * No DOM, no map.
 */
import type { Floor } from '../campus'
import { toHall, within, type Hall } from '../hallFrames'
import { halls } from './halls'
import { eachFace, type Drawings, type FloorDrawing } from './indoorFloor'
import type { Storey } from '../mapFloors'
import type { Spot } from './indoorFaces'
import { slabOf } from './storeys'

/** A stair, with a place to stand before its first and its last step, in the drawing's metres over Floor 1. */
export interface Well {
  lower: Floor
  upper: Floor
  foot: Spot
  head: Spot
  /** The faces of its steps and half landings, as the drawings have them, from the lowest. */
  faces: readonly Face[]
}
type Face = readonly [Spot, Spot, Spot]

export const floors: readonly Floor[] = ['B', '1', '2', '3', '4']
/** One step, and how far apart two of a flight may be on the plan. */
const [RISE, GAP] = [0.45, 0.35]
/** A half landing is no longer than this. */
const LANDING = 3.5
/** The widest a well is. The rows of a lecture theatre are wider. */
const WIDEST = 10
/** How far from a step one may stand, and how far from a wall. */
const [REACH, ROOM] = [2.4, 0.34]
/** What is between these heights over a floor is in the way. */
const [KNEE, HEAD] = [0.45, 1.8]
/** The grid on which ways are tried, and how far one must get on it. */
const [PACE, AWAY] = [0.2, 1.4]
/** Buckets of the plan, metres. */
const BUCKET = 1

/** How high over its floor's height a part of a floor can be: Floor 1 has three levels, Building 06 is higher. */
const levels = (floor: Storey) => {
  const steps = floor === '1' ? [-1, 0, 1] : floor === '3' ? [0, 1.71] : [0]
  return steps.map((step) => slabOf(floor) + step)
}
const middle = ([a, b, c]: Face): Spot => [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]

/** The faces of one floor by where they are: what one stands on, what is in the way, and the steps. */
const surveys = new WeakMap<FloorDrawing, ReturnType<typeof look>>()
function survey(drawing: FloorDrawing, floor: Storey) {
  const seen = surveys.get(drawing) ?? look(drawing, floor)
  surveys.set(drawing, seen)
  return seen
}
function look(drawing: FloorDrawing, floor: Storey) {
  const standing = new Map<number, Face[]>()
  const solid = new Map<number, Face[]>()
  const stepped = new Map<number, Face[]>()
  /** By their middles. */
  const treads = new Map<Spot, Face>()
  const heights = levels(floor)
  const file = (list: Map<number, Face[]>, face: Face) => {
    const [[west, east], [north, south]] = [0, 2].map((k) => [
      Math.floor((Math.min(face[0][k], face[1][k], face[2][k]) - ROOM) / BUCKET),
      Math.floor((Math.max(face[0][k], face[1][k], face[2][k]) + ROOM) / BUCKET),
    ])
    for (let i = west; i <= east; i++)
      for (let j = north; j <= south; j++) {
        const key = i * 1000 + j
        const there = list.get(key)
        if (there) there.push(face)
        else list.set(key, [face])
      }
  }
  eachFace(drawing, floor, (a, b, c, tread) => {
    const [low, high] = [Math.min(a[1], b[1], c[1]), Math.max(a[1], b[1], c[1])]
    const face: Face = [a, b, c]
    if (high - low < 0.01) {
      if (tread) {
        treads.set(middle(face), face)
        if (heights.some((height) => low > height + 0.05 && low < height + RISE)) file(stepped, face)
      } else if (heights.some((height) => low > height - 0.05 && low < height + 0.1)) file(standing, face)
    }
    if (heights.some((height) => low < height + HEAD && high > height + KNEE)) file(solid, face)
  })
  const near = (list: Map<number, Face[]>, x: number, z: number) =>
    list.get(Math.floor(x / BUCKET) * 1000 + Math.floor(z / BUCKET)) ?? []
  /** The height of the floor at a place that no step is on. */
  const under = (x: number, z: number) =>
    near(stepped, x, z).some((face) => beside(face, x, z) < 0.1)
      ? -Infinity
      : near(standing, x, z).reduce((best, face) => (inside(face, x, z) ? Math.max(best, face[0][1]) : best), -Infinity)
  /** Whether a person fits there, or on the way there. */
  const free = (x: number, z: number, y: number, room: number) =>
    near(solid, x, z).every((face) => {
      const heights = face.map((p) => p[1])
      return Math.min(...heights) > y + HEAD || Math.max(...heights) < y + KNEE || beside(face, x, z) > room
    })
  /** Whether one can walk on from there, as a drawing can have a strip of floor behind a wall. */
  const open = (x: number, z: number, y: number) => {
    const seen = new Set(['0 0'])
    const next = [[0, 0]]
    for (const [i, j] of next) {
      if (Math.hypot(i, j) * PACE > AWAY) return true
      for (const [u, w] of [
        [i + 1, j],
        [i - 1, j],
        [i, j + 1],
        [i, j - 1],
      ]) {
        const [key, px, pz] = [u + ' ' + w, x + u * PACE, z + w * PACE]
        if (seen.has(key)) continue
        seen.add(key)
        if (Math.abs(under(px, pz) - y) < RISE && free(px, pz, y, ROOM - 0.06)) next.push([u, w])
      }
    }
    return false
  }
  const fits = (x: number, z: number, y: number) => free(x, z, y, ROOM) && open(x, z, y)
  return { treads, under, free, fits, heights }
}
type Survey = ReturnType<typeof survey>

function inside([a, b, c]: Face, x: number, z: number) {
  // A face without a size has every place in it.
  if (Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) < 1e-6) return false
  const side = (p: Spot, q: Spot) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0])
  const [r, s, t] = [side(a, b), side(b, c), side(c, a)]
  return (r >= 0 && s >= 0 && t >= 0) || (r <= 0 && s <= 0 && t <= 0)
}
/** How far a place is from a face on the plan. */
function beside(face: Face, x: number, z: number) {
  if (inside(face, x, z)) return 0
  return Math.min(
    ...face.map((p, i) => {
      const q = face[(i + 1) % 3]
      const [dx, dz] = [q[0] - p[0], q[2] - p[2]]
      const t = Math.min(1, Math.max(0, ((x - p[0]) * dx + (z - p[2]) * dz) / (dx * dx + dz * dz || 1)))
      return Math.hypot(x - p[0] - t * dx, z - p[2] - t * dz)
    }),
  )
}

/** The steps that lead on from one to the next, with the flights that meet at a half landing. */
function flights(steps: readonly Spot[]) {
  const group = steps.map((_, i) => i)
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])))
  const order = steps.map((_, i) => i).sort((i, j) => steps[i][0] - steps[j][0])
  // A step is two triangles or more, whose middles are up to a flight's width apart.
  const join = (far: number, rise: number) => {
    for (const [n, i] of order.entries())
      for (let m = n + 1; m < order.length && steps[order[m]][0] - steps[i][0] <= far; m++) {
        const j = order[m]
        if (
          Math.abs(steps[i][1] - steps[j][1]) <= rise &&
          Math.hypot(steps[i][0] - steps[j][0], steps[i][2] - steps[j][2]) <= far
        )
          group[root(i)] = root(j)
      }
  }
  join(1 + GAP, RISE)
  const list = () => {
    const found = new Map<number, Spot[]>()
    steps.forEach((step, i) => {
      const there = found.get(root(i))
      if (there) there.push(step)
      else found.set(root(i), [step])
    })
    return [...found.values()]
  }
  let all = list().map((of) => of.sort((a, b) => a[1] - b[1]))
  for (let joined = true; joined; ) {
    joined = false
    for (const low of all) {
      const top = low.at(-1)!
      const next = all.find(
        (one) =>
          one !== low &&
          one.at(-1)![1] > top[1] + RISE &&
          one[0][1] > top[1] - 0.05 &&
          one[0][1] - top[1] < 2 * RISE &&
          Math.hypot(one[0][0] - top[0], one[0][2] - top[2]) < LANDING,
      )
      if (!next) continue
      all = [...all.filter((one) => one !== low && one !== next), [...low, ...next]]
      joined = true
      break
    }
  }
  return all
}

/** The places round a step, the one a pace off first: nearer, one would stand on the next step. */
const paces = (() => {
  const all: { dx: number; dz: number; far: number; cost: number }[] = []
  for (let dx = -REACH; dx <= REACH; dx += PACE)
    for (let dz = -REACH; dz <= REACH; dz += PACE) {
      const far = Math.hypot(dx, dz)
      if (far <= REACH) all.push({ dx, dz, far, cost: Math.abs(far - 0.9) })
    }
  return all.sort((a, b) => a.cost - b.cost)
})()

/** Where to stand on a floor by a stair: by its first step, or by its last one. */
function landing(
  { under, free, fits, heights }: Survey,
  steps: readonly Spot[],
  end: 'foot' | 'head',
): Spot | undefined {
  const rises = (y: number, height: number) => {
    const rise = end === 'foot' ? y - height : height - y
    return rise > 0.02 && rise < RISE
  }
  // The highest first, as a half landing can be as high as another part of the floor is.
  // A wall or a rail can be drawn across the last step. Then a place next to it does, without a clear way.
  for (const [level, sight] of [...heights].reverse().flatMap((one) => [[one, true] as const, [one, false] as const])) {
    let [best, least] = [undefined as Spot | undefined, Infinity]
    const tried = new Set<string>()
    for (const [x, y, z] of steps) {
      const place = Math.round(x * 3) + ' ' + Math.round(z * 3)
      if (!rises(y, level) || tried.has(place)) continue
      tried.add(place)
      for (const { dx, dz, far, cost } of paces) {
        if (cost >= least) break
        const height = under(x + dx, z + dz)
        if (Math.abs(height - level) > 0.1 || !free(x + dx, z + dz, height, ROOM)) continue
        let clear = true
        for (let t = PACE; sight && t < far && clear; t += PACE)
          clear = free(x + (dx * t) / far, z + (dz * t) / far, height, 0.05)
        if (!clear || !fits(x + dx, z + dz, height)) continue
        best = [x + dx, height, z + dz]
        least = cost
        break
      }
    }
    if (best) return best
  }
  return undefined
}

const known = new WeakMap<FloorDrawing, Well[]>()
/** The stairs from a floor down to the one under it. */
export function wellsUnder(upper: Floor, drawings: Drawings): Well[] {
  const lower = floors[floors.indexOf(upper) - 1]
  const [over, below] = [drawings[upper], lower && drawings[lower]]
  if (!over || !below) return []
  const kept = known.get(over)
  if (kept) return kept
  const [top, bottom] = [survey(over, upper), survey(below, lower)]
  const limit = Math.max(...levels(upper))
  const floorUnder = Math.min(...levels(lower))
  // Each drawing cuts a flight at its own height, so they have it together.
  const both = new Map<string, Spot>()
  for (const step of [...top.treads.keys(), ...bottom.treads.keys()])
    if (step[1] < limit && step[1] > floorUnder) both.set(step.map((v) => Math.round(v * 5)).join(), step)
  // The measured stairs, as one of them is beside the rows of a theatre.
  const own = halls.filter(({ id, floors: of }) => id.startsWith('stair-') && lower in of && upper in of)
  const groups = new Map<Hall | undefined, Spot[]>()
  for (const step of both.values()) {
    const hall = own.find((one) => within(one.extent, toHall(one, step[0], step[2])))
    groups.set(hall, [...(groups.get(hall) ?? []), step])
  }
  const wells = [...groups.values()].flatMap(flights).flatMap((steps): Well[] => {
    const size = [0, 2].map((k) => {
      const along = steps.map((step) => step[k])
      return Math.max(...along) - Math.min(...along)
    })
    if (steps.at(-1)![1] - steps[0][1] < 1.5 || Math.max(...size) > WIDEST) return []
    const [foot, head] = [landing(bottom, steps, 'foot'), landing(top, steps, 'head')]
    return foot && head && head[1] - foot[1] > 1.5
      ? [{ lower, upper, foot, head, faces: steps.map((step) => (top.treads.get(step) ?? bottom.treads.get(step))!) }]
      : []
  })
  known.set(over, wells)
  return wells
}
/** The stairs that a floor has, up and down. */
export const stairWells = (drawings: Drawings, floor: Floor): Well[] =>
  floors
    .slice(Math.max(1, floors.indexOf(floor)), floors.indexOf(floor) + 2)
    .flatMap((upper) => wellsUnder(upper, drawings))

/** Moves a place on a floor to the nearest one where a person fits, or nowhere when there is none within reach. */
export function settler(drawing: FloorDrawing, floor: Storey) {
  const { under, free, fits } = survey(drawing, floor)
  return (x: number, y: number, z: number): Spot | undefined => {
    if (free(x, z, y, 0.2) && Math.abs(under(x, z) - y) < 0.6) return [x, under(x, z), z]
    let [best, least] = [undefined as Spot | undefined, Infinity]
    for (const { dx, dz, far } of paces) {
      const height = far < least ? under(x + dx, z + dz) : -Infinity
      if (Math.abs(height - y) > 0.6 || !fits(x + dx, z + dz, height)) continue
      best = [x + dx, height, z + dz]
      least = far
    }
    return best
  }
}
