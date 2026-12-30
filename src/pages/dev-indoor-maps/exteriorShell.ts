import type { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import type { WallPieces } from './shellFaces'

type Drawing = ReturnType<typeof decodeOpenIndoorDrawing>

/** Written by scripts/indoor-maps/wall_posts.py beside the floors' plain walls. */
export interface ShellWalls {
  /** Triangles to leave out, each as the difference from the one before. */
  omit: number[]
  /** x, z, x, z, foot, top (millimetres) and colour. */
  walls: number[][]
}

/** The exterior with its walls run straight past the piers that the floors draw as plain walls. */
export function plainShell(shell: Drawing, { omit, walls }: ShellWalls): Drawing {
  const retired = new Set<number>()
  let triangle = 0
  for (const step of omit) retired.add((triangle += step))
  const count = shell.positions.length / 3
  const positions = new Float32Array(shell.positions.length + 12 * walls.length)
  const colors = new Uint8Array(positions.length)
  positions.set(shell.positions)
  colors.set(shell.colors)
  // The shared section comes first. It holds the walls that the ground may cut.
  const shared: number[] = []
  const rest: number[] = []
  for (let i = 0; i < shell.indices.length; i += 3) {
    if (retired.has(i / 3)) continue
    const target = i < shell.common ? shared : rest
    target.push(shell.indices[i], shell.indices[i + 1], shell.indices[i + 2])
  }
  walls.forEach(([ax, az, bx, bz, foot, top, colour], n) => {
    const first = count + 4 * n
    const corners = [
      [ax, foot, az],
      [bx, foot, bz],
      [ax, top, az],
      [bx, top, bz],
    ]
    corners.forEach((corner, i) => {
      const at = 3 * (first + i)
      positions.set(
        corner.map((mm) => mm / 1000),
        at,
      )
      colors.set([colour >> 16, (colour >> 8) & 255, colour & 255], at)
    })
    const target = foot === 0 || top === 0 ? shared : rest
    target.push(first, first + 2, first + 1, first + 1, first + 2, first + 3)
  })
  const indices = new Uint32Array([...shared, ...rest])
  return { ...shell, positions, colors, indices, common: shared.length, solidEnd: indices.length }
}

/** Triangles of the outside walls that the ground covers up to the top, by the LiDAR survey
 * beside them. The map's own terrain is smoother and can sag below a deck's edge, which left the
 * wall of the storey below hanging in view. `ground` takes the drawing's metres and
 * gives the height above Floor 1. */
export function buriedWalls(shell: Drawing, ground: (x: number, z: number) => number | null) {
  const { positions: p, indices } = shell
  const buried: number[] = []
  for (let i = 0; i < shell.common; i += 6) {
    const corners = [...new Set(indices.subarray(i, i + 6))].map((k) => p.subarray(3 * k, 3 * k + 3))
    const top = Math.max(...corners.map(([, y]) => y))
    const [a, b, ...more] = corners.filter(([, y]) => y === 0)
    if (!b || more.length || top <= 0) continue
    const [dx, dz] = [b[0] - a[0], b[2] - a[2]]
    const length = Math.hypot(dx, dz)
    if (!length) continue
    // Every two metres along the wall, on both sides: two metres off, or four where the survey
    // has a hole at the building's edge.
    const count = Math.max(2, Math.ceil(length / 2))
    const beside = (k: number, side: number) => {
      const t = (k + 0.5) / count
      const at = (metres: number) =>
        ground(a[0] + dx * t + (dz / length) * metres * side, a[2] + dz * t - (dx / length) * metres * side)
      return at(2) ?? at(4)
    }
    const heights = Array.from({ length: count }, (_, k) => [beside(k, 1), beside(k, -1)])
    if (heights.filter(([outside]) => outside !== null).length < 0.6 * count) continue
    if (heights.flat().some((h) => h !== null && h < top - 0.25)) continue
    buried.push(i / 3, i / 3 + 1)
  }
  return buried
}

/** The outside walls under a floor that stands above the height the map cuts the building at, each as x, z, x, z in
 * millimetres. `sides` has the cut floor's own walls: x, z, x, z and foot, in the drawing's metres. The exterior is cut
 * at one height for the whole campus, so without these the raised floor hangs over a gap. */
export function wallsUnder(shell: Drawing, sides: number[][], cut: number, floor: number) {
  const { positions: p, indices } = shell
  const near = sides.flatMap(([ax, az, bx, bz, foot]) => {
    const [dx, dz] = [bx - ax, bz - az]
    const run = Math.hypot(dx, dz)
    return run ? [{ ax, az, dx, dz, run, foot }] : []
  })
  const found = new Map<string, number[] | undefined>()
  for (let i = 0; i < shell.common; i += 3) {
    const corners = [...indices.subarray(i, i + 3)].map((k) => p.subarray(3 * k, 3 * k + 3))
    const heights = corners.map(([, y]) => y)
    if (Math.min(...heights) > cut || Math.max(...heights) < floor) continue
    const ends = new Map(corners.map(([x, , z]) => [`${x},${z}`, [x, z]]))
    if (ends.size !== 2) continue
    const [[ax, az], [bx, bz]] = [...ends.values()].sort(([ax, az], [bx, bz]) => ax - bx || az - bz)
    const [dx, dz] = [bx - ax, bz - az]
    const length = Math.hypot(dx, dz)
    const wall = [ax, az, bx, bz].map((metres) => Math.round(metres * 1000))
    const key = wall.join()
    if (length < 0.01 || found.has(key)) continue
    found.set(key, undefined)
    const beside = near.filter(
      (w) =>
        Math.min(w.ax, w.ax + w.dx) < bx + 0.7 &&
        Math.max(w.ax, w.ax + w.dx) > ax - 0.7 &&
        Math.abs(w.dx * dz - w.dz * dx) <= 0.1 * w.run * length,
    )
    // The lowest floor wall within 70 cm that runs the same way, a quarter, half and three quarters along.
    const feet = [0.25, 0.5, 0.75].map((t) => {
      const [x, z] = [ax + dx * t, az + dz * t]
      let foot = Infinity
      for (const w of beside) {
        const u = Math.max(0, Math.min(1, ((x - w.ax) * w.dx + (z - w.az) * w.dz) / w.run ** 2))
        if (Math.hypot(x - w.ax - u * w.dx, z - w.az - u * w.dz) < 0.7) foot = Math.min(foot, w.foot)
      }
      return foot
    })
    if (feet.filter((foot) => Math.abs(foot - floor) < 0.05).length >= 2) found.set(key, wall)
  }
  // Where a wall steps in or out, the short side of the step has no floor wall that runs its way.
  const walls = [...found.values()].filter((wall) => wall !== undefined)
  const ends = new Set(walls.flatMap(([ax, az, bx, bz]) => [`${ax},${az}`, `${bx},${bz}`]))
  for (const [key, wall] of found) {
    const [ax, az, bx, bz] = key.split(',').map(Number)
    if (!wall && Math.hypot(bx - ax, bz - az) < 700 && ends.has(`${ax},${az}`) && ends.has(`${bx},${bz}`))
      walls.push([ax, az, bx, bz])
  }
  return walls.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3])
}

/** The drawing with those triangles first, for the map to draw without colour: they stand for the
 * bank in front of the building, and hide what is under a deck behind them. */
export function hideWalls<T extends Drawing>(shell: T, triangles: number[]) {
  const set = new Set(triangles)
  const first = shell.indices.filter((_, i) => set.has(Math.floor(i / 3)))
  const rest = shell.indices.filter((_, i) => !set.has(Math.floor(i / 3)))
  return { ...shell, indices: new Uint32Array([...first, ...rest]), hidden: first.length }
}

/** Written by scripts/indoor-maps/wall_storeys.py. */
export type WallStoreys = { building: string; floors: number[]; ring: number[][] }[]

/** One colour per storey: the drawing's own up to Floor 3, then a paler one. */
const storeyColours = [0x8a9da9, 0x96abb4, 0xa7b8be]
/** The upper walls, and the darker one that a raised roof was carried up with. */
const upperWalls = new Set([...storeyColours, 0x758c9d])
const DECK = 4.4

/** The outline as flat numbers, west to east first, so most walls are ruled out at once. */
function outline(ring: number[][]) {
  const at = new Float64Array(ring.flat())
  const [xs, zs] = [0, 1].map((k) => ring.map((q) => q[k]))
  const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
  return (x: number, z: number) => {
    if (x < west || x > east || z < north || z > south) return false
    let odd = false
    for (let i = 0, j = at.length - 2; i < at.length; j = i, i += 2) {
      const az = at[i + 1]
      const bz = at[j + 1]
      if (az > z !== bz > z && x < ((at[j] - at[i]) * (z - az)) / (bz - az) + at[i]) odd = !odd
    }
    return odd
  }
}

/** Change the colour of the outside walls at the floors the windows stand on. The drawing keeps
 * the model's 3 m storeys, which the cutaways need, so this is for the closed exterior only. */
export function storeyWalls<T extends Drawing & { hidden?: number }>(
  shell: T,
  blocks: WallStoreys,
): T & { walls: WallPieces } {
  const { positions: p, colors, indices } = shell
  const count = p.length / 3
  const levels = blocks.map((b) => ({ holds: outline(b.ring), floors: b.floors.map((f) => f / 1000) }))
  const points: number[] = []
  const tints: number[] = []
  // Cut walls take the place of their triangle, so what the ranges below count stays in order.
  const cuts: { at: number; order: number[] }[] = []
  const walls = new Map<number, readonly [number, number, number]>()
  for (let i = 0; i < indices.length; i += 3) {
    const at = 3 * indices[i]
    const colour = (colors[at] << 16) | (colors[at + 1] << 8) | colors[at + 2]
    if (!upperWalls.has(colour)) continue
    const [a, b, c] = [0, 1, 2].map((k) => {
      const v = 3 * indices[i + k]
      return [p[v], p[v + 1], p[v + 2]]
    })
    const low = Math.min(a[1], b[1], c[1])
    const same = (u: number[], v: number[]) => u[0] === v[0] && u[2] === v[2]
    if (low < DECK - 0.01 || !(same(a, b) || same(b, c) || same(c, a))) continue
    const far = same(a, b) ? c : b
    const block = levels.find(({ holds }) => holds((a[0] + far[0]) / 2, (a[2] + far[2]) / 2))
    // The penthouses stand on the roof and keep their own colour.
    if (!block || (colour === 0x758c9d && low > 14 && !block.floors.some((f) => f > low))) continue
    const order: number[] = []
    const own = [(a[0] + far[0]) / 2, (a[2] + far[2]) / 2, Math.max(a[1], b[1], c[1]) - low] as const
    let rest = [a, b, c]
    block.floors.forEach((floor, n) => {
      const next = block.floors[n + 1] ?? Infinity
      const part = clip(clip(rest, floor, 1), next, -1)
      for (let k = 1; k + 1 < part.length; k++) {
        walls.set(count + points.length / 3, own)
        for (const corner of [part[0], part[k], part[k + 1]]) {
          order.push(count + points.length / 3)
          points.push(...corner)
          tints.push(storeyColours[n] >> 16, (storeyColours[n] >> 8) & 255, storeyColours[n] & 255)
        }
      }
      rest = clip(rest, next, 1)
    })
    cuts.push({ at: i, order })
  }
  const positions = new Float32Array(p.length + points.length)
  positions.set(p)
  positions.set(points, p.length)
  const tinted = new Uint8Array(positions.length)
  tinted.set(colors)
  tinted.set(tints, p.length)
  const next = new Uint32Array(indices.length + cuts.reduce((sum, { order }) => sum + order.length - 3, 0))
  let from = 0
  let to = 0
  for (const { at, order } of cuts) {
    next.set(indices.subarray(from, at), to)
    next.set(order, to + at - from)
    to += at - from + order.length
    from = at + 3
  }
  next.set(indices.subarray(from), to)
  const moved = (end: number) => cuts.reduce((sum, { at, order }) => (at < end ? sum + order.length - 3 : sum), end)
  return {
    ...shell,
    walls,
    positions,
    colors: tinted,
    indices: next,
    common: moved(shell.common),
    solidEnd: moved(shell.solidEnd),
    ...(shell.hidden === undefined ? {} : { hidden: moved(shell.hidden) }),
  }
}

/** Metres. The top of a step in a wall is narrower than this, and a roof is wider. */
const LEDGE = 0.35
/** The heights of the storeys as they were drawn, 3 m each. */
const drawnStoreys = [DECK, DECK + 3, DECK + 6, DECK + 9]

/** The storeys were drawn one by one, a few centimetres off each other. The tops of those steps have a roof's colour, a
 * thin pale line on a plain wall. They take their wall's colour and count as a piece of it. */
export function wallLedges<T extends Drawing & { walls?: WallPieces }>(
  shell: T,
  blocks: WallStoreys,
): T & { walls: WallPieces } {
  const { positions: p, colors, indices } = shell
  const levels = blocks.map((b) => ({ holds: outline(b.ring), floors: b.floors.map((f) => f / 1000) }))
  const found: { at: number; n: number; spots: number[][]; joins: string[] }[] = []
  const parent = new Map<string, string>()
  const top = (key: string): string => {
    const up = parent.get(key) ?? key
    return up === key ? key : top(up)
  }
  const wide = new Map<string, number>()
  for (let i = 0; i < indices.length; i += 3) {
    const spots = [0, 1, 2].map((k) => [...p.subarray(3 * indices[i + k], 3 * indices[i + k] + 3)])
    const [a, b, c] = spots
    if (a[1] < DECK - 0.01 || Math.abs(a[1] - b[1]) > 1e-3 || Math.abs(a[1] - c[1]) > 1e-3) continue
    const [x, z] = [0, 2].map((k) => (a[k] + b[k] + c[k]) / 3)
    if (!drawnStoreys.some((y) => Math.abs(y - a[1]) < 0.02)) continue
    // The colour is that of the wall below the step.
    const n = levels.find(({ holds }) => holds(x, z))?.floors.filter((f) => f < a[1] - 0.02).length ?? 0
    const joins = spots.map((q) => q.map((v) => Math.round(v * 1000)).join())
    for (const key of joins.slice(1)) parent.set(top(key), top(joins[0]))
    found.push({ at: i, n, spots, joins })
  }
  for (const {
    spots: [a, b, c],
    joins,
  } of found) {
    const area = Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]))
    const long = Math.max(
      ...[
        [a, b],
        [b, c],
        [c, a],
      ].map(([q, r]) => Math.hypot(q[0] - r[0], q[2] - r[2])),
    )
    const key = top(joins[0])
    wide.set(key, Math.max(wide.get(key) ?? 0, long && area / long))
  }
  const ledges = found.filter(({ joins }) => wide.get(top(joins[0]))! < LEDGE)
  const count = p.length / 3
  const positions = new Float32Array(p.length + 9 * ledges.length)
  positions.set(p)
  const tinted = new Uint8Array(positions.length)
  tinted.set(colors)
  const next = indices.slice()
  const walls = new Map(shell.walls)
  ledges.forEach(({ at, n, spots }, i) => {
    const rgb = storeyColours[Math.max(n - 1, 0)]
    spots.forEach((spot, k) => {
      const v = count + 3 * i + k
      next[at + k] = v
      positions.set(spot, 3 * v)
      tinted.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255], 3 * v)
    })
    const middle = (k: number) => spots.reduce((sum, spot) => sum + spot[k], 0) / 3
    walls.set(count + 3 * i, [middle(0), middle(2), Infinity])
  })
  return { ...shell, walls, positions, colors: tinted, indices: next }
}

/** The rooms' walls, slabs and seats. From outside they only show where the ground is wrongly drawn over them. */
const roomColours = new Set([0x8c9faa, 0xaac3ce, 0xa9c3ce])
const wallColours = new Set([...upperWalls, 0x758c9c, 0x7895a5])

/** Puts the rooms first among what is drawn over the ground, up to `rooms`, and then the walls, up to `rooted`. Where the
 * real ground is higher than a storey's floor, it has to hide them on the closed building. An open one keeps the walls in
 * view. Its rooms stay hidden while Floor 1 is open, where they lay on the grass as plates; from a higher floor one looks
 * down on them in the halls. */
export function rootedWalls<T extends Drawing & { hidden?: number }>(shell: T): T & { rooms: number; rooted: number } {
  const { colors, indices, common, solidEnd } = shell
  const [rooms, walls, rest]: number[][] = [[], [], []]
  for (let i = common; i < solidEnd; i += 3) {
    const at = 3 * indices[i]
    const colour = (colors[at] << 16) | (colors[at + 1] << 8) | colors[at + 2]
    const own = roomColours.has(colour) ? rooms : wallColours.has(colour) ? walls : rest
    own.push(indices[i], indices[i + 1], indices[i + 2])
  }
  const next = indices.slice()
  next.set([...rooms, ...walls, ...rest], common)
  return { ...shell, indices: next, rooms: common + rooms.length, rooted: common + rooms.length + walls.length }
}

/** The part of a flat shape above (1) or below (-1) a height. */
function clip(points: number[][], height: number, side: 1 | -1) {
  if (!Number.isFinite(height)) return side < 0 ? points : []
  const off = ([, y]: number[]) => side * (y - height)
  return points.flatMap((p, i) => {
    const q = points[(i + 1) % points.length]
    const [u, v] = [off(p), off(q)]
    const cross =
      u * v < -1e-9 ? [p.map((value, k) => (k === 1 ? height : value + ((q[k] - value) * u) / (u - v)))] : []
    return u >= 0 ? [p, ...cross] : cross
  })
}
