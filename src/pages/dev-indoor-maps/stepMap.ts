/**
 * What a person sees round them on a hallway: the other ways they could take and how far the floor is open.
 * `plainSteps.ts` asks it which bends need words. Read from the walking statistics' own packet
 * (`campus-stats.bin`). Metres in the drawing's own x and z. No DOM.
 */
import { statKinds, type StatPlaceRow, type StatsPacket } from './campusStats'
import type { Storey } from './mapFloors'

/** In metres: x, and z down the plan. A height after them is not looked at. */
export type Spot = readonly [x: number, z: number, ...rest: number[]]
type Wall = [ax: number, az: number, bx: number, bz: number]
type Landmark = { kind: 'lift' | 'stairs' | 'washroom'; storey: number; at: Spot }

export interface StepMap {
  storey: (floor: Storey) => number
  /** The network's own points within so many metres of here. */
  near: (storey: number, at: Spot, metres: number) => number[]
  /** Metres of open floor from here along a unit direction, up to `max`. */
  clear: (storey: number, at: Spot, way: Spot, max: number) => number
  sees: (storey: number, from: Spot, to: Spot) => boolean
  /** Headings of the ways on from a point, leaving out those `walked` and any shorter than `min` over open floor. */
  branches: (node: number, walked: ReadonlySet<number>, min: number) => { heading: number; to: number }[]
  leads: (from: number, to: number, min: number) => boolean
  /** The closest lift, stairs or washroom in sight, within 4 m. */
  landmark: (storey: number, at: Spot) => Landmark['kind'] | undefined
}

const LEVEL = statKinds.indexOf('level')
const CELL = 4
const LANDMARK = 4
export const apart = (a: Spot, b: Spot) => Math.hypot(b[0] - a[0], b[1] - a[1])
/** Degrees, turning left as they grow. z runs down the plan. */
export const headingOf = (a: Spot, b: Spot) => (Math.atan2(a[1] - b[1], b[0] - a[0]) * 180) / Math.PI

function sums(values: readonly number[], scale: number) {
  let sum = 0
  return values.map((v) => (sum += v) / scale)
}

/** Walls in 4 m squares, so that a look along a hallway reads only those beside it. */
function wallsOf(rings: readonly number[][]) {
  const walls: Wall[] = []
  const cells = new Map<string, Wall[]>()
  for (const ring of rings) {
    const xs = sums(
      ring.filter((_, i) => i % 2 === 0),
      100,
    )
    const zs = sums(
      ring.filter((_, i) => i % 2 === 1),
      100,
    )
    xs.forEach((ax, i) => {
      const [az, bx, bz] = [zs[i], xs[(i + 1) % xs.length], zs[(i + 1) % xs.length]]
      const wall: Wall = [ax, az, bx, bz]
      walls.push(wall)
      for (let c = Math.floor(Math.min(ax, bx) / CELL); c <= Math.floor(Math.max(ax, bx) / CELL); c++)
        for (let r = Math.floor(Math.min(az, bz) / CELL); r <= Math.floor(Math.max(az, bz) / CELL); r++) {
          const key = c + ',' + r
          const cell = cells.get(key)
          if (cell) cell.push(wall)
          else cells.set(key, [wall])
        }
    })
  }
  return { walls, cells }
}

export function stepMap(data: StatsPacket): StepMap {
  const { storey: storeyOf } = data.nodes
  const xs = sums(data.nodes.x, 1000)
  const zs = sums(data.nodes.z, 1000)
  const spot = (n: number): Spot => [xs[n], zs[n]]
  const links = xs.map((): { to: number; length: number }[] => [])
  sums(data.edges.from, 1).forEach((from, i) => {
    const to = from + data.edges.to[i]
    if (from === to || data.edges.kind[i] !== LEVEL) return
    const length = data.edges.length[i] / 1000
    links[from].push({ to, length })
    links[to].push({ to: from, length })
  })
  const nodes = new Map<string, number[]>()
  xs.forEach((x, n) => {
    const key = [storeyOf[n], Math.floor(x), Math.floor(zs[n])].join()
    const cell = nodes.get(key)
    if (cell) cell.push(n)
    else nodes.set(key, [n])
  })
  const floors = data.open.map(wallsOf)
  const landmarks = (['lift', 'stairs', 'washroom'] as const).flatMap((kind) =>
    data.targets[kind].flatMap((row: StatPlaceRow) =>
      row[7].map((n): Landmark => ({ kind, storey: storeyOf[n], at: spot(n) })),
    ),
  )

  function inside(storey: number, [x, z]: Spot) {
    let within = false
    for (const [ax, az, bx, bz] of floors[storey].walls)
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) within = !within
    return within
  }
  function clear(storey: number, at: Spot, way: Spot, max: number) {
    const { cells } = floors[storey]
    let best = max
    const seen = new Set<string>()
    for (let t = 0; t <= best + CELL / 2; t += CELL / 2) {
      const [col, row] = [Math.floor((at[0] + way[0] * t) / CELL), Math.floor((at[1] + way[1] * t) / CELL)]
      for (let c = col - 1; c <= col + 1; c++)
        for (let r = row - 1; r <= row + 1; r++) {
          const key = c + ',' + r
          if (seen.has(key)) continue
          seen.add(key)
          for (const [ax, az, bx, bz] of cells.get(key) ?? []) {
            const [vx, vz, wx, wz] = [bx - ax, bz - az, ax - at[0], az - at[1]]
            const across = way[0] * vz - way[1] * vx
            if (Math.abs(across) < 1e-9) continue
            const far = (wx * vz - wz * vx) / across
            const along = (wx * way[1] - wz * way[0]) / across
            if (far > 1e-6 && far < best && along >= 0 && along <= 1) best = far
          }
        }
    }
    return best
  }
  function sees(storey: number, from: Spot, to: Spot) {
    const far = apart(from, to)
    if (far < 1e-6) return true
    return clear(storey, from, [(to[0] - from[0]) / far, (to[1] - from[1]) / far], far) >= far - 1e-6
  }

  const known = new Map<string, boolean>()
  /** Whether a person can walk on through `to` for more than `min` metres. A line into a closed room is no way on. */
  function leads(from: number, to: number, min: number) {
    const key = [from, to, min].join()
    const kept = known.get(key)
    if (kept !== undefined) return kept
    const done = new Set([from])
    const queue = [{ node: to, length: links[from].find((l) => l.to === to)?.length ?? 0 }]
    let found = false
    while (queue.length && !found) {
      queue.sort((a, b) => b.length - a.length)
      const { node, length } = queue.pop()!
      if (done.has(node)) continue
      done.add(node)
      if (!inside(storeyOf[node], spot(node))) continue
      found = length >= min
      for (const link of links[node])
        if (!done.has(link.to)) queue.push({ node: link.to, length: length + link.length })
    }
    known.set(key, found)
    return found
  }

  return {
    storey: (floor) => data.storeys.indexOf(floor),
    near(storey, at, metres) {
      const found: number[] = []
      for (let x = Math.floor(at[0] - metres); x <= Math.floor(at[0] + metres); x++)
        for (let z = Math.floor(at[1] - metres); z <= Math.floor(at[1] + metres); z++)
          for (const n of nodes.get([storey, x, z].join()) ?? []) if (apart(spot(n), at) <= metres) found.push(n)
      return found
    },
    clear,
    sees,
    leads,
    branches(node, walked, min) {
      return links[node].flatMap(({ to, length }) => {
        if (walked.has(to) || !leads(node, to, min)) return []
        // The first link can be a stub at right angles to where it goes, so look 2 m along.
        let [last, end, far] = [node, to, length]
        while (far < 2) {
          const on = links[end]
            .filter((l) => l.to !== last && leads(end, l.to, 2))
            .sort((a, b) => b.length - a.length)[0]
          if (!on) break
          ;[last, end, far] = [end, on.to, far + on.length]
        }
        return [{ heading: headingOf(spot(node), spot(end)), to }]
      })
    },
    landmark(storey, at) {
      for (const kind of ['lift', 'stairs', 'washroom'] as const)
        if (
          landmarks.some(
            (l) => l.kind === kind && l.storey === storey && apart(l.at, at) <= LANDMARK && sees(storey, at, l.at),
          )
        )
          return kind
      return undefined
    },
  }
}
