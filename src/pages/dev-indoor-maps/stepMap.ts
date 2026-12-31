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
  /** Whether open floor is drawn here. */
  inside: (storey: number, at: Spot) => boolean
  /** Metres to the nearest wall or thing that stands on the floor, up to `max`, which is 1 at most. */
  room: (storey: number, at: Spot, max: number) => number
  /** The corners of walls, and of what stands on the floor, in the box round these places. */
  corners: (storey: number, round: readonly Spot[]) => Spot[]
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
  /** By whole metre down the plan, for whether a point is on the floor. */
  const rows = new Map<number, Wall[]>()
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
      for (let r = Math.floor(Math.min(az, bz)); r <= Math.floor(Math.max(az, bz)); r++) {
        const row = rows.get(r)
        if (row) row.push(wall)
        else rows.set(r, [wall])
      }
      for (let c = Math.floor(Math.min(ax, bx) / CELL); c <= Math.floor(Math.max(ax, bx) / CELL); c++)
        for (let r = Math.floor(Math.min(az, bz) / CELL); r <= Math.floor(Math.max(az, bz) / CELL); r++) {
          const key = c + ',' + r
          const cell = cells.get(key)
          if (cell) cell.push(wall)
          else cells.set(key, [wall])
        }
    })
  }
  return { walls, cells, rows }
}

/** What stands on the floor by storey, as closed rings in whole centimetres (`route-obstacles.json`). */
export type Obstacles = Partial<Record<Storey, readonly number[][]>>

export function stepMap(data: StatsPacket, obstacles: Obstacles = {}): StepMap {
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
    for (const [ax, az, bx, bz] of floors[storey].rows.get(Math.floor(z)) ?? [])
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
  /** What stands on the floor, and with it the floor's own walls, in 1 m squares. Made for the storeys asked for. */
  const stands: (Map<number, Wall[]> | undefined)[] = []
  const square = (x: number, z: number) => Math.floor(x) * 65536 + Math.floor(z)
  const metre = (storey: number) => {
    const made = stands[storey]
    if (made) return made
    const squares = new Map<number, Wall[]>()
    const things = (obstacles[data.storeys[storey]] ?? []).flatMap((ring) => {
      const corners = ring.flatMap((x, i): Spot[] => (i % 2 ? [] : [[x / 100, ring[i + 1] / 100]]))
      return corners.map(([ax, az], i): Wall => [ax, az, ...(corners[(i + 1) % corners.length] as [number, number])])
    })
    for (const wall of [...floors[storey].walls, ...things]) {
      const [ax, az, bx, bz] = wall
      const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)))
      const own = new Set<number>()
      for (let n = 0; n <= parts; n++) {
        const [x, z] = [ax + ((bx - ax) * n) / parts, az + ((bz - az) * n) / parts]
        for (const c of [x - 1, x, x + 1]) for (const r of [z - 1, z, z + 1]) own.add(square(c, r))
      }
      for (const key of own) {
        const known = squares.get(key)
        if (known) known.push(wall)
        else squares.set(key, [wall])
      }
    }
    return (stands[storey] = squares)
  }
  function room(storey: number, [x, z]: Spot, max: number) {
    let least = max
    for (const [ax, az, bx, bz] of metre(storey).get(square(x, z)) ?? []) {
      const [dx, dz] = [bx - ax, bz - az]
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
      least = Math.min(least, Math.hypot(ax + t * dx - x, az + t * dz - z))
    }
    return least
  }
  function corners(storey: number, round: readonly Spot[]) {
    const [xs, zs] = [round.map(([x]) => x), round.map(([, z]) => z)]
    const [west, east] = [Math.min(...xs), Math.max(...xs)]
    const [north, south] = [Math.min(...zs), Math.max(...zs)]
    const found = new Set<Wall>()
    for (let c = Math.floor(west); c <= Math.floor(east); c++)
      for (let r = Math.floor(north); r <= Math.floor(south); r++)
        for (const wall of metre(storey).get(square(c, r)) ?? [])
          if (wall[0] >= west && wall[0] <= east && wall[1] >= north && wall[1] <= south) found.add(wall)
    return [...found].map(([x, z]): Spot => [x, z])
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
    inside,
    room,
    corners,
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
