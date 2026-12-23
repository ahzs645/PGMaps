/**
 * How a block's wood gets out: the mapped road it meets, whether that road joins the highway, and the
 * drive to the nearest mills. Worked out from the road atlas and the mill list. Every distance to a
 * road not built yet is a straight line, and says so where it is printed.
 *
 * DOM- and network-free.
 */
import type { Position } from 'geojson'
import type { Structure } from '@/lib/forestry/bridges'
import type { Mill } from '@/lib/forestry/mills'
import { isGrownIn, type AtlasRoad, type Box, type RoadKind } from '@/lib/forestry/roadAtlas'
import {
  distanceM,
  lineIntersections,
  lineLengthM,
  nearestOnLine,
  polygonParts,
  roundPoint,
} from '../../block-planning/crossings/geometry'

type Shape = GeoJSON.Polygon | GeoJSON.MultiPolygon
type Point = [number, number]

/** How far past a block every mapped road is read: wider only while none found joins a highway. */
export const ROADS_NEAR_KM = [10, 25, 40] as const
/** How far past the mills roads are read: the highway between two valleys can swing well outside both. */
export const HAUL_MARGIN_KM = 35
/** Mills followed for each block. */
export const MILLS_FOLLOWED = 4
/** A mill further than this from any road read is not reached. */
const MILL_REACH_M = 6000
/** Streets inside a town are not read, so what is left past the last road read is longer than it is straight. */
const STREETS = 1.3

export interface RoadTouch {
  name?: string
  kind: RoadKind
  surface: string
  /** Straight-line gap from the block's edge, in metres. Zero where the road enters or meets the block. */
  metres: number
  /** Mapped water the straight line to the road crosses. Absent when it was not read. */
  crosses?: { water: string[]; streams: number }
  /** Who the road is held under, from the forest tenure record at that spot. Null when none is mapped there. */
  tenure?: { kind: 'fsr' | 'permit'; file: string; active: boolean } | null
  /** The gap's two ends: on the block, and on the road. */
  from: Point
  at: Point
}
export interface MillHaul {
  id: string
  company: string
  town: string
  makes: string[]
  capacity?: number
  confirmed: boolean
  km: number
  pavedKm: number
  ferry: boolean
  /** The way a loaded truck first goes, and the named roads it follows. */
  heading: string
  via: string[]
  line: Point[]
  /** The ministry's bridges and large culverts on the way. Absent when the register was not read. */
  bridges?: { count: number; weak: Structure[] }
}
/** What a loaded truck may weigh on BC's highways, in tonnes. The register rounds bridges built for it to 63. */
export const LOADED_T = 63.5
/** A bridge is as close to its road as this on the map, in metres. */
const ON_ROAD_M = 50
/** One that will not carry a loaded truck, or that nobody has rated. */
const isWeak = ({ tonnes, closed }: Structure) => closed || tonnes === undefined || tonnes < Math.floor(LOADED_T)
function bridgesOn(lines: readonly Position[][], structures: readonly Structure[]) {
  const on = structures.filter(({ at }) =>
    lines.some((line) => {
      const reach = 0.001
      if (!line.some((p, i) => nearStretch(line[i - 1] ?? p, p, at, reach))) return false
      return nearestOnLine(at, line).distanceM <= ON_ROAD_M
    }),
  )
  return { count: on.length, weak: on.filter(isWeak).sort((a, b) => (a.tonnes ?? 0) - (b.tonnes ?? 0)) }
}
/** The box round a stretch of road, grown by `reach` degrees of latitude and twice that of longitude, holds a point. */
const nearStretch = (a: Position, b: Position, at: Position, reach: number) =>
  Math.min(a[0], b[0]) - 2 * reach < at[0] &&
  Math.max(a[0], b[0]) + 2 * reach > at[0] &&
  Math.min(a[1], b[1]) - reach < at[1] &&
  Math.max(a[1], b[1]) + reach > at[1]
export interface DrawnRoad {
  kind: RoadKind
  grownIn?: true
  line: Point[]
}
export interface AccessFacts {
  /** The nearest mapped road a truck can follow out to a highway. */
  road?: RoadTouch
  /** The nearest forest service road, when that is another road. */
  fsr?: RoadTouch
  /** Another road, a little further to build to, with a much shorter drive to a mill. */
  shorter?: { road: RoadTouch; mill: string; km: number; saves: number }
  /** A closer road on the far side of a river or lake. */
  across?: RoadTouch
  /** A mapped road that is closer, but that the map does not join to the way out. */
  apart?: RoadTouch
  /** A closer road the atlas marks as grown in. */
  grownIn?: RoadTouch
  mills: MillHaul[]
  /** The mapped roads close to the block, to draw. */
  roads: DrawnRoad[]
}

/** What each kilometre counts for when choosing between ways: trucks keep to the better road. */
function cost({ kind, surface }: AtlasRoad) {
  if (kind === 'ferry') return 3
  if (kind === 'highway') return 1
  if (surface === 'paved') return 1.1
  if (kind === 'public' || kind === 'fsr') return surface === 'rough' ? 1.8 : 1.3
  return surface === 'rough' ? 2.4 : 1.6
}

const DIRECTIONS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']
function heading(a: Position, b: Position) {
  const east = (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180)
  const degrees = (Math.atan2(east, b[1] - a[1]) * 180) / Math.PI
  return DIRECTIONS[Math.round(((degrees + 360) % 360) / 45) % 8]
}

interface Edge {
  a: number
  b: number
  road: AtlasRoad
  metres: number
}
export interface RoadNetwork {
  points: Position[]
  edges: Edge[]
  /** The edges at each point. */
  at: number[][]
  /** The points joined to a highway. */
  out: Uint8Array
}

/** How far a ferry's line may stop short of the road, and how much highway makes a way out. */
const BERTH_M = 400
const WAY_OUT_M = 5000
/** The roads as a network. Roads the atlas marks as grown in carry nobody, so they are left out. */
export function roadNetwork(roads: readonly AtlasRoad[]): RoadNetwork {
  const index = new Map<string, number>()
  const points: Position[] = []
  const at: number[][] = []
  const node = (p: Position) => {
    const key = p[0].toFixed(6) + ',' + p[1].toFixed(6)
    let i = index.get(key)
    if (i === undefined) {
      i = points.length
      index.set(key, i)
      points.push(p)
      at.push([])
    }
    return i
  }
  const edges: Edge[] = []
  const seen = new Set<number>()
  for (const road of roads) {
    if (seen.has(road.id) || isGrownIn(road)) continue
    seen.add(road.id)
    const a = node(road.line[0])
    const b = node(road.line.at(-1)!)
    at[a].push(edges.length)
    if (b !== a) at[b].push(edges.length)
    edges.push({ a, b, road, metres: lineLengthM(road.line) })
  }
  // A ferry's line stops at its berth, a little short of the road it meets.
  for (const { a, b, road } of [...edges])
    if (road.kind === 'ferry')
      for (const berth of [a, b]) {
        let near = -1
        let metres = BERTH_M
        points.forEach((p, i) => {
          const d = i === a || i === b ? Infinity : distanceM(p, points[berth])
          if (d < metres) [near, metres] = [i, d]
        })
        if (near < 0) continue
        at[berth].push(edges.length)
        at[near].push(edges.length)
        edges.push({ a: berth, b: near, road: { ...road, line: [points[berth], points[near]] }, metres })
      }
  // A piece with a real length of highway in it leads out. A cut-off scrap of one does not.
  const piece = new Int32Array(points.length).fill(-1)
  const highway: number[] = []
  for (let start = 0; start < points.length; start++) {
    if (piece[start] >= 0) continue
    const id = highway.push(0) - 1
    const stack = [start]
    piece[start] = id
    while (stack.length)
      for (const e of at[stack.pop()!]) {
        const { a, b, road, metres } = edges[e]
        if (road.kind === 'highway') highway[id] += metres
        for (const next of [a, b])
          if (piece[next] < 0) {
            piece[next] = id
            stack.push(next)
          }
      }
  }
  const out = Uint8Array.from(piece, (id) => (highway[id] >= WAY_OUT_M ? 1 : 0))
  return { points, edges, at, out }
}

/** The shortest way from a point to every other, by a heap of (cost, point). */
function ways(network: RoadNetwork, starts: { node: number; cost: number; metres: number }[]) {
  const { points, edges, at } = network
  const best = new Float64Array(points.length).fill(Infinity)
  const gone = new Float64Array(points.length)
  const from = new Int32Array(points.length).fill(-1)
  const heap: [number, number][] = []
  const push = (item: [number, number]) => {
    let i = heap.push(item) - 1
    while (i > 0) {
      const up = (i - 1) >> 1
      if (heap[up][0] <= heap[i][0]) break
      ;[heap[up], heap[i]] = [heap[i], heap[up]]
      i = up
    }
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      for (let i = 0; ; ) {
        const l = 2 * i + 1
        if (l >= heap.length) break
        const s = l + 1 < heap.length && heap[l + 1][0] < heap[l][0] ? l + 1 : l
        if (heap[s][0] >= heap[i][0]) break
        ;[heap[s], heap[i]] = [heap[i], heap[s]]
        i = s
      }
    }
    return top
  }
  for (const s of starts)
    if (s.cost < best[s.node]) {
      best[s.node] = s.cost
      gone[s.node] = s.metres
      push([s.cost, s.node])
    }
  while (heap.length) {
    const [spent, n] = pop()
    if (spent > best[n]) continue
    for (const e of at[n]) {
      const { a, b, road, metres } = edges[e]
      const next = a === n ? b : a
      const total = spent + metres * cost(road)
      if (total < best[next]) {
        best[next] = total
        gone[next] = gone[n] + metres
        from[next] = e
        push([total, next])
      }
    }
  }
  return { best, from, gone }
}

interface Touching extends RoadTouch {
  road: AtlasRoad
  /** Metres along the road from its start to `at`. */
  along: number
}

/** The nearest point of each road to the block, nearest road first. Roads past `within` metres are left out. */
function touching(block: Shape, roads: readonly AtlasRoad[], within: number): Touching[] {
  const rings = polygonParts(block).map((rings) => rings[0])
  const edge = rings.flat()
  const [west, east] = [Math.min(...edge.map((p) => p[0])), Math.max(...edge.map((p) => p[0]))]
  const [south, north] = [Math.min(...edge.map((p) => p[1])), Math.max(...edge.map((p) => p[1]))]
  const dy = within / 111_195
  const dx = dy / Math.cos((south * Math.PI) / 180)
  const close = (p: Position) => p[0] > west - dx && p[0] < east + dx && p[1] > south - dy && p[1] < north + dy
  // A long straight stretch can pass the block with both its ends far away.
  const passes = (a: Position, b: Position) =>
    Math.max(a[0], b[0]) > west - dx &&
    Math.min(a[0], b[0]) < east + dx &&
    Math.max(a[1], b[1]) > south - dy &&
    Math.min(a[1], b[1]) < north + dy
  const found: Touching[] = []
  for (const road of roads) {
    if (!road.line.some((p, i) => passes(road.line[i - 1] ?? p, p))) continue
    let best = { metres: Infinity, from: road.line[0], at: road.line[0], along: 0 }
    const keep = (metres: number, from: Position, at: Position, along: number) => {
      if (metres < best.metres) best = { metres, from, at, along }
    }
    // The shortest gap between a line and a ring ends on a corner of one of them, unless they cross:
    // steps along the road find a crossing whose corners all lie outside.
    let along = 0
    road.line.forEach((p, i) => {
      const last = road.line[i - 1]
      const length = last ? distanceM(last, p) : 0
      const steps = last && passes(last, p) ? Math.max(1, Math.ceil(length / 40)) : 1
      for (let k = 1; k <= steps; k++) {
        const t = last ? k / steps : 1
        const q: Position = last ? [last[0] + t * (p[0] - last[0]), last[1] + t * (p[1] - last[1])] : p
        if (!close(q)) continue
        for (const ring of rings) {
          const near = nearestOnLine(q, ring)
          keep(insideRing(q, ring) ? 0 : near.distanceM, near.point, q, along + t * length)
        }
      }
      along += length
    })
    for (const ring of rings)
      for (const p of ring) {
        const near = nearestOnLine(p, road.line)
        keep(near.distanceM, p, near.point, near.alongM)
      }
    if (best.metres <= within) {
      const { metres, from, at, along: here } = best
      found.push({
        road,
        ...(road.name ? { name: road.name } : {}),
        kind: road.kind,
        surface: road.surface,
        metres: Math.round(metres),
        from: roundPoint(metres === 0 ? at : from),
        at: roundPoint(at),
        along: here,
      })
    }
  }
  return found.sort((a, b) => a.metres - b.metres)
}
function insideRing(p: Position, ring: Position[]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i], ring[j]]
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

/** Both ways off a road from a point part way along it. */
const leaves = (e: Edge, along: number) => [
  { node: e.a, cost: along * cost(e.road), metres: along },
  { node: e.b, cost: Math.max(0, e.metres - along) * cost(e.road), metres: Math.max(0, e.metres - along) },
]
const touch = ({ road: _road, along: _along, ...kept }: Touching): RoadTouch => kept

/** The end of a route nearest a mill, over the roads that were read. */
function millNode({ points, out }: RoadNetwork, mill: Mill) {
  let best = -1
  let metres = MILL_REACH_M
  points.forEach((p, i) => {
    if (!out[i]) return
    const d = distanceM(p, [mill.lng, mill.lat])
    if (d < metres) [best, metres] = [i, d]
  })
  return best < 0 ? null : { node: best, metres }
}

/** Drops the points a route's line does not need at the scale it is drawn. */
function thinned(line: Position[], metres: number, near?: { fine: number; first: number }): Point[] {
  const kept: Position[] = []
  let gone = 0
  for (const [i, p] of line.entries()) {
    if (i) gone += distanceM(line[i - 1], p)
    const step = near && gone < near.first ? near.fine : metres
    if (!kept.length || i === line.length - 1 || distanceM(kept.at(-1)!, p) >= step) kept.push(p)
  }
  return kept.map((p) => [Number(p[0].toFixed(5)), Number(p[1].toFixed(5))])
}

/** How far round a block mapped roads are kept to draw, and how many. */
const DRAWN_M = 2000
const MOST_DRAWN = 600
/** One highway is one name, whichever way it runs there. */
const plainName = (name: string) => name.replace(/^[NSEW] (?=.*\bHwy\b)/, '').replace(/^(Hwy \w+) [NSEW]$/, '$1')
/** How far a truck has gone when the way it left by is read. */
const LEAVING_M = 1500
/** A named road followed for less than this is a turn, not part of the directions. */
const WORTH_NAMING_M = 800

/** Mapped water round a block: streams as lines, rivers and lakes by their shores. */
export interface Water {
  streams: Position[][]
  water: { name: string; line: Position[] }[]
}
function crossed({ from, at }: RoadTouch, { streams, water }: Water) {
  const cuts = (line: Position[]) => lineIntersections([from, at], line).length > 0
  return {
    water: [...new Set(water.filter((w) => cuts(w.line)).map((w) => w.name))],
    streams: streams.filter(cuts).length,
  }
}

export function accessOf(
  block: Shape,
  network: RoadNetwork,
  roads: readonly AtlasRoad[],
  mills: readonly Mill[],
  water?: Water,
  structures?: readonly Structure[],
) {
  const edgeOf = new Map(network.edges.map((e) => [e.road.id, e]))
  const joined = (t: Touching) => {
    const e = edgeOf.get(t.road.id)
    return Boolean(e && t.kind !== 'ferry' && network.out[e.a])
  }
  // Most blocks have a way out close by, and measuring to every road for miles round is slow.
  let near: Touching[] = []
  let start: Touching | undefined
  for (const within of [2000, 5000, 10_000, ROADS_NEAR_KM.at(-1)! * 1000]) {
    near = touching(block, roads, within)
    start = near.find(joined)
    if (start) break
  }
  const wet = (t: RoadTouch) => Boolean(water && t.metres > 0 && crossed(t, water).water.length)
  const keep = (t: Touching): RoadTouch => ({
    ...touch(t),
    ...(water && t.metres > 0 ? { crosses: crossed(t, water) } : {}),
  })
  let across: Touching | undefined
  if (start && wet(start)) {
    // A road on this side is the better start, if one is within reach of the same search.
    near = touching(block, roads, start.metres + MORE_ROAD_M)
    const dry = near.find((t) => joined(t) && !wet(t))
    if (dry) [across, start] = [start, dry]
  }
  const reach = Math.max(DRAWN_M, Math.min(start?.metres ?? 0, 5000) + 500)
  const facts: AccessFacts = {
    mills: [],
    roads: touching(block, roads, reach)
      .slice(0, MOST_DRAWN)
      .map(({ road }) => ({
        kind: road.kind,
        ...(isGrownIn(road) ? { grownIn: true as const } : {}),
        line: thinned(road.line, 30),
      })),
  }
  // Closer roads are worth knowing only where they save building something.
  const closer = (t: Touching) => !start || t.metres < start.metres - 50
  const apart = near.find((t) => !isGrownIn(t) && t.kind !== 'ferry' && !joined(t) && closer(t))
  const grownIn = near.find((t) => isGrownIn(t) && closer(t))
  if (apart) facts.apart = touch(apart)
  if (grownIn) facts.grownIn = touch(grownIn)
  if (!start) return facts
  facts.road = keep(start)
  if (across) facts.across = keep(across)
  if (start.kind !== 'fsr') {
    const fsr = touching(
      block,
      roads.filter((r) => r.kind === 'fsr'),
      10_000,
    ).find(joined)
    if (fsr) facts.fsr = touch(fsr)
  }
  const own = edgeOf.get(start.road.id)!
  const { best, from } = ways(network, leaves(own, start.along))
  for (const mill of mills) {
    const end = millNode(network, mill)
    if (!end || !Number.isFinite(best[end.node])) continue
    // Back from the mill to the block, then turned round.
    const steps: { road: AtlasRoad; metres: number; line: Position[] }[] = []
    let node = end.node
    while (from[node] >= 0) {
      const e = network.edges[from[node]]
      steps.push({ road: e.road, metres: e.metres, line: e.b === node ? e.road.line : [...e.road.line].reverse() })
      node = e.a === node ? e.b : e.a
    }
    // The part of the first road between where the block meets it and its end.
    const forward = node === own.b
    const cutAt = splitAt(own.road.line, start.along)
    steps.push({
      road: own.road,
      metres: forward ? Math.max(0, own.metres - start.along) : start.along,
      line: forward
        ? [start.at, ...own.road.line.slice(cutAt)]
        : [start.at, ...own.road.line.slice(0, cutAt).reverse()],
    })
    steps.reverse()
    const line = steps.flatMap((s) => s.line)
    const metres = steps.reduce((sum, s) => sum + s.metres, 0)
    const named = new Map<string, number>()
    for (const s of steps) {
      const name = s.road.name && plainName(s.road.name)
      if (name) named.set(name, (named.get(name) ?? 0) + s.metres)
    }
    let gone = 0
    const leaving = line.find((p, i) => i > 0 && (gone += distanceM(line[i - 1], p)) >= LEAVING_M) ?? line.at(-1)!
    facts.mills.push({
      id: mill.id,
      company: mill.company,
      town: mill.town,
      makes: mill.makes,
      ...(mill.capacity ? { capacity: mill.capacity } : {}),
      confirmed: mill.confirmed,
      km: Math.round((metres + end.metres * STREETS) / 100) / 10,
      pavedKm: Math.round(steps.reduce((sum, s) => sum + (s.road.surface === 'paved' ? s.metres : 0), 0) / 100) / 10,
      ferry: steps.some((s) => s.road.kind === 'ferry'),
      heading: heading(start.at, leaving),
      via: [...named].filter(([, m]) => m >= WORTH_NAMING_M).map(([name]) => name),
      // Fine round the block, where the map opens on it, and coarse for the long drive after.
      line: thinned(line, 400, { fine: 40, first: 12_000 }),
      ...(structures
        ? {
            bridges: bridgesOn(
              steps.map((s) => s.line),
              structures,
            ),
          }
        : {}),
    })
  }
  facts.mills.sort((a, b) => a.km - b.km)
  const shorter = shorterWay(
    network,
    edgeOf,
    touching(block, roads, start.metres + MORE_ROAD_M).filter((t) => joined(t) && !wet(t)),
    start,
    mills,
  )
  if (shorter) facts.shorter = { ...shorter, road: keep(shorter.road) }
  return facts
}
/** Building this much further is worth looking at when the drive is this much shorter, ten times over. */
const MORE_ROAD_M = 3000
const LESS_DRIVE_KM = 10
/** A road further from the block that a mill is much closer by, as across a river. */
function shorterWay(
  network: RoadNetwork,
  edgeOf: Map<number, Edge>,
  choices: Touching[],
  start: Touching,
  mills: readonly Mill[],
): { road: Touching; mill: string; km: number; saves: number } | undefined {
  // From each mill back to every road, by distance alone.
  const drives = mills.flatMap((mill) => {
    const end = millNode(network, mill)
    return end ? [{ mill, ...ways(network, [{ node: end.node, cost: 0, metres: end.metres * STREETS }]) }] : []
  })
  const drive = (t: Touching) => {
    const e = edgeOf.get(t.road.id)!
    return drives
      .flatMap(({ mill, best, gone }) =>
        leaves(e, t.along).map((l) => ({
          mill: `${mill.company}, ${mill.town}`,
          cost: best[l.node] + l.cost,
          km: (gone[l.node] + l.metres) / 1000,
        })),
      )
      .sort((a, b) => a.cost - b.cost)[0]
  }
  const now = drive(start)
  if (!now || !Number.isFinite(now.cost)) return
  let found: ReturnType<typeof shorterWay>
  let gain = 0
  for (const t of choices) {
    const more = (t.metres - start.metres) / 1000
    const way = drive(t)
    // The better road counts for something, but only kilometres that are really saved are offered.
    const saves = Math.min(now.km - way.km, (now.cost - way.cost) / 1000)
    // Net of the building, counted ten to one, so a long spur is not offered for a small saving.
    if (saves < LESS_DRIVE_KM || saves < 10 * more || saves - 10 * more <= gain) continue
    gain = saves - 10 * more
    found = { road: t, mill: way.mill, km: Math.round(way.km), saves: Math.round(now.km - way.km) }
  }
  return found
}

function splitAt(line: Position[], along: number) {
  let gone = 0
  for (let i = 1; i < line.length; i++) {
    gone += distanceM(line[i - 1], line[i])
    if (gone > along) return i
  }
  return line.length
}

export const around = (points: Position[], km: number, step = 0.1): Box => {
  const lng = points.map((p) => p[0])
  const lat = points.map((p) => p[1])
  const dy = km / 111.2
  const dx = dy / Math.cos((Math.max(...lat) * Math.PI) / 180)
  // Outward to a step, so neighbouring blocks ask for the same box and it is read once.
  const down = (n: number) => Number((Math.floor(n / step) * step).toFixed(4))
  const up = (n: number) => Number((Math.ceil(n / step) * step).toFixed(4))
  return [
    down(Math.min(...lng) - dx),
    down(Math.min(...lat) - dy),
    up(Math.max(...lng) + dx),
    up(Math.max(...lat) + dy),
  ]
}

/** What to read for a block: the box holding the roads near it, the mills to follow, and the box out to them. */
export function accessPlan(block: Shape, mills: readonly Mill[]) {
  const edge = polygonParts(block).flatMap((rings) => rings[0])
  const middle = edge[0]
  const nearest = [...mills]
    .sort((a, b) => distanceM(middle, [a.lng, a.lat]) - distanceM(middle, [b.lng, b.lat]))
    .slice(0, MILLS_FOLLOWED)
  return {
    near: ROADS_NEAR_KM.map((km) => around(edge, km)),
    mills: nearest,
    haul: around([...edge, ...nearest.map((m) => [m.lng, m.lat])], HAUL_MARGIN_KM),
    // Mills in one town share a box.
    towns: [...new Map(nearest.map((m) => around([[m.lng, m.lat]], 12, 0.2)).map((box) => [box.join(), box])).values()],
  }
}

/** The drawn road that passes a point on the network. */
export function lineAt(roads: readonly DrawnRoad[], at: Point): Point[] | undefined {
  const flat = Math.cos((at[1] * Math.PI) / 180)
  const gap = (line: Point[]) =>
    Math.min(
      ...line.slice(1).map((b, i) => {
        const [ax, ay] = [(line[i][0] - at[0]) * flat, line[i][1] - at[1]]
        const [dx, dy] = [(b[0] - line[i][0]) * flat, b[1] - line[i][1]]
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
        return Math.hypot(ax + t * dx, ay + t * dy)
      }),
    )
  const best = roads.map(({ line }) => ({ line, gap: gap(line) })).sort((a, b) => a.gap - b.gap)[0]
  // Drawn lines are simplified, so the point may sit a little off its own road: about 100 m at most.
  return best && best.gap < 0.001 ? best.line : undefined
}
