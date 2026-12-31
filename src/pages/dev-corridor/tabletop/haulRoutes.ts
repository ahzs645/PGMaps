import { arcHead, arcTail, type RoadNetwork } from '@pgmaps/geo-toolkit/calculations/road-network'
import { roadSearchTree, treeRoute } from '@pgmaps/geo-toolkit/calculations/road-search'
import { sampleAt, type Ground, type Mine, type NodeXY } from './catalogue'
import type { SiteMap } from './landmarks'

/**
 * Where the haul trucks run. No mine publishes its haul roads and OpenStreetMap has few of them inside a pit, so a route
 * is the easiest way for a loaded truck over the surveyed ground between two places picked off it, by way of a mapped
 * road where there is one. It is an illustration: nothing here is a record of a real truck or a real road.
 */
const runs: Record<Mine, [from: NodeXY, to: NodeXY][]> = {
  gibraltar: [
    [
      [128, 124],
      [150, 62],
    ],
    [
      [195, 135],
      [176, 158],
    ],
    [
      [262, 150],
      [212, 80],
    ],
  ],
  highland: [
    [
      [120, 82],
      [146, 114],
    ],
    [
      [137, 172],
      [192, 176],
    ],
    [
      [140, 60],
      [176, 88],
    ],
  ],
  fording: [
    [
      [215, 108],
      [172, 20],
    ],
    [
      [128, 128],
      [68, 80],
    ],
    [
      [202, 62],
      [236, 88],
    ],
  ],
  milligan: [
    [
      [150, 130],
      [232, 104],
    ],
    [
      [112, 196],
      [150, 172],
    ],
    [
      [140, 50],
      [158, 24],
    ],
  ],
  willow: [
    [
      [185, 130],
      [150, 76],
    ],
    [
      [225, 165],
      [70, 92],
    ],
    [
      [165, 105],
      [130, 30],
    ],
  ],
}

/** An east, south, diagonal or knight's move from each node. Its reverse is the same edge's other arc. */
const moves = [
  [1, 0],
  [0, 1],
  [1, 1],
  [-1, 1],
  [2, 1],
  [1, 2],
  [-1, 2],
  [-2, 1],
]
/** How much dearer a metre is as it steepens: a loaded truck is comfortable to 8% and all but stopped at 20%. */
const climb = (grade: number) => 1 + (grade / 0.08) ** 4

function terrainNetwork(grid: Ground): RoadNetwork {
  const { columns, rows } = grid
  const nodeCount = columns * rows
  const from: number[] = [],
    to: number[] = [],
    length: number[] = []
  const degree = new Uint32Array(nodeCount + 1)
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < columns; col++) {
      const a = row * columns + col
      if (grid.dm[a] === null) continue
      for (const [x, y] of moves) {
        if (col + x < 0 || col + x >= columns || row + y >= rows) continue
        const b = a + y * columns + x
        if (grid.dm[b] === null) continue
        from.push(a)
        to.push(b)
        length.push(Math.hypot(x, y) * grid.step)
        degree[a + 1]++
        degree[b + 1]++
      }
    }
  for (let i = 0; i < nodeCount; i++) degree[i + 1] += degree[i]
  const arcs = new Uint32Array(from.length * 2)
  const next = degree.slice()
  from.forEach((a, edge) => {
    arcs[next[a]++] = edge * 2
    arcs[next[to[edge]]++] = edge * 2 + 1
  })
  const none = new Uint8Array(0)
  return {
    nodeCount,
    edgeCount: from.length,
    edgeFrom: Uint32Array.from(from),
    edgeTo: Uint32Array.from(to),
    edgeLength: Float32Array.from(length),
    arcStart: degree,
    arcs,
    // A search reads only the links and their lengths.
    nodes: new Float64Array(0),
    edgeClass: none,
    edgeName: new Uint16Array(0),
    edgeFlags: none,
    pointStart: new Uint32Array(0),
    points: new Float64Array(0),
    elevations: null,
    classes: [],
    names: [''],
    meta: {},
  }
}

/** The nodes a mapped road crosses, where the going is easier. */
function mappedRoad(grid: Ground, map: SiteMap | null) {
  const on = new Uint8Array(grid.dm.length)
  for (const { layer, paths } of map?.features ?? []) {
    if (layer !== 'service') continue
    for (const path of paths)
      for (let i = 1; i < path.length; i++) {
        const [a, b] = [path[i - 1], path[i]]
        const n = Math.ceil(2 * Math.hypot(b[0] - a[0], b[1] - a[1])) || 1
        for (let k = 0; k <= n; k++)
          on[Math.round(a[1] + ((b[1] - a[1]) * k) / n) * grid.columns + Math.round(a[0] + ((b[0] - a[0]) * k) / n)] = 1
      }
  }
  return on
}

const smooth = (values: number[], reach: number) =>
  values.map((_, i) => {
    // The window narrows towards the ends, so the first and last points stay where they are.
    const r = Math.min(reach, i, values.length - 1 - i)
    let sum = 0
    for (let k = i - r; k <= i + r; k++) sum += values[k]
    return sum / (2 * r + 1)
  })

/** Evenly spaced points of a route, in grid columns and rows with metres of height. */
export interface HaulRoute {
  /** Metres from one point to the next. */
  gap: number
  x: number[]
  y: number[]
  z: number[]
  /** Seconds from the start to each point, loaded and away, and from the end, empty and back. */
  away: number[]
  back: number[]
}

/** Metres a second on the level. A real truck does about 11; at that a 3 km pit looks still. */
const PACE = 32
export const LOADING = 7
export const TIPPING = 7

function route(grid: Ground, nodes: number[]): HaulRoute | null {
  const cols = smooth(
    nodes.map((n) => n % grid.columns),
    2,
  )
  const rows = smooth(
    nodes.map((n) => Math.floor(n / grid.columns)),
    2,
  )
  const along = [0]
  for (let i = 1; i < nodes.length; i++)
    along.push(along[i - 1] + Math.hypot(cols[i] - cols[i - 1], rows[i] - rows[i - 1]) * grid.step)
  const total = along[along.length - 1]
  const count = Math.ceil(total / (grid.step / 2))
  if (count < 8) return null
  const gap = total / count
  const x: number[] = [],
    y: number[] = [],
    ground: number[] = []
  for (let i = 0, k = 1; i <= count; i++) {
    const s = i * gap
    while (k < along.length - 1 && along[k] < s) k++
    const t = Math.min(1, (s - along[k - 1]) / (along[k] - along[k - 1] || 1))
    x.push(cols[k - 1] + (cols[k] - cols[k - 1]) * t)
    y.push(rows[k - 1] + (rows[k] - rows[k - 1]) * t)
    const z = sampleAt(grid, [x[i], y[i]])
    ground.push(z ?? ground[i - 1] ?? grid.low)
  }
  const z = smooth(ground, 3)
  const time = (heights: number[]) => {
    const at = [0]
    for (let i = 1; i < heights.length; i++) {
      const grade = (heights[i] - heights[i - 1]) / gap
      // Slowest loaded and climbing, and held back a little going down.
      at.push(at[i - 1] + (gap / PACE) * (1 + (grade > 0 ? 7 : -2.5) * Math.max(-0.2, Math.min(0.2, grade))))
    }
    return at
  }
  return { gap, x, y, z, away: time(z), back: time([...z].reverse()) }
}

const found = new WeakMap<Ground, { map: SiteMap | null; routes: HaulRoute[] }>()
/** A mine's routes, searched for once: a fifth of a second each time would show when the height scale changes. */
export function haulRoutes(grid: Ground, map: SiteMap | null): HaulRoute[] {
  const known = found.get(grid)
  if (known?.map === map) return known.routes
  const routes = search(grid, map)
  found.set(grid, { map, routes })
  return routes
}

function search(grid: Ground, map: SiteMap | null): HaulRoute[] {
  const network = terrainNetwork(grid)
  const mapped = mappedRoad(grid, map)
  const cost = (arc: number) => {
    const [a, b] = [arcTail(network, arc), arcHead(network, arc)]
    const run = network.edgeLength[arc >> 1]
    const grade = Math.abs(grid.dm[a]! - grid.dm[b]!) / 10 / run
    // Benches and ramps are level across; a hillside is not.
    const side = Number.isFinite(grid.slopes[b]) ? (grid.slopes[b] / 25) ** 2 : 1
    return run * (climb(grade) + side) * (mapped[a] && mapped[b] ? 0.5 : 1)
  }
  const node = ([x, y]: NodeXY) => y * grid.columns + x
  return runs[grid.site].flatMap(([from, to]) => {
    const target = node(to)
    const arcs = treeRoute(network, roadSearchTree(network, node(from), cost, { target }), target)
    if (!arcs?.length) return []
    const line = route(grid, [node(from), ...arcs.map((arc) => arcHead(network, arc))])
    return line ? [line] : []
  })
}

/** Trucks to a route: about one for each 650 m, so a route is neither empty nor a queue. */
export const trucksOn = ({ x, gap }: HaulRoute) => Math.max(2, Math.min(6, Math.round(((x.length - 1) * gap) / 650)))
export const cycle = ({ away, back }: HaulRoute) => LOADING + away[away.length - 1] + TIPPING + back[back.length - 1]

export interface Truck {
  /** Points along the route, with a fraction. */
  at: number
  /** 1 going away loaded, -1 coming back, and between while it turns round. */
  way: number
  /** How far the body is raised, 0 to 1. */
  tip: number
  /** How much of the load is on, 0 to 1. */
  load: number
}

const ease = (t: number) => t * t * (3 - 2 * t)
const clamp = (t: number) => Math.max(0, Math.min(1, t))
function reached(times: number[], t: number) {
  let low = 0,
    high = times.length - 1
  while (high - low > 1) {
    const mid = (low + high) >> 1
    if (times[mid] <= t) low = mid
    else high = mid
  }
  return low + clamp((t - times[low]) / (times[high] - times[low] || 1))
}
/** A truck's part of the round trip: it loads, climbs out, turns and tips, and comes back empty. */
export function truckAt(route: HaulRoute, seconds: number): Truck {
  const last = route.x.length - 1
  let t = seconds % cycle(route)
  if (t < LOADING) {
    const part = t / LOADING
    return { at: 0, way: -1 + 2 * ease(clamp(part / 0.4)), tip: 0, load: clamp((part - 0.45) / 0.45) }
  }
  t -= LOADING
  const out = route.away[last]
  if (t < out) return { at: reached(route.away, t), way: 1, tip: 0, load: 1 }
  t -= out
  if (t < TIPPING) {
    const part = t / TIPPING
    const tip = ease(clamp((part - 0.35) / 0.25)) * (1 - ease(clamp((part - 0.75) / 0.25)))
    return { at: last, way: 1 - 2 * ease(clamp(part / 0.35)), tip, load: 1 - clamp((part - 0.5) / 0.2) }
  }
  return { at: last - reached(route.back, t - TIPPING), way: -1, tip: 0, load: 0 }
}
