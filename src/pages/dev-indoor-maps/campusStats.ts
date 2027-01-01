/**
 * How far each part of the campus is from a washroom, a way out, a lift or the stairs, and the longest
 * walk indoors. It runs on a copy of the public walking network (`campus-stats.bin`, written by
 * `scripts/indoor-maps/prepare-stats.mjs`) with the access rules the directions use, so a figure here is
 * the distance the directions give for the same trip. No DOM, no network and no worker.
 */
import { gunzipSync, strFromU8 } from 'fflate'
import {
  statPace,
  type CampusStats,
  type FurthestPair,
  type GroupStat,
  type Nearest,
  type RoomStat,
  type StatPlace,
  type StatPoint,
  type StatProfile,
  type StatTarget,
  type StatWalk,
} from './campusStatsTypes'
import type { FloorLine, Storey } from './mapFloors'
import type { XY } from './walking'

/** What a stretch of the network is, by its position here. */
export const statKinds = ['level', 'steps', 'stairs', 'lift', 'unconfirmed lift', 'sport lift'] as const
const [LEVEL, , STAIRS, LIFT, UNCONFIRMED, SPORT_LIFT] = statKinds.keys()

/** Millimetres throughout. Heights are above the storey's own zero. */
export type StatPlaceRow = [
  key: string,
  number: string,
  name: string,
  building: string,
  storey: number,
  x: number,
  z: number,
  /** Where its door meets the network. A place the directions refuse has none. */
  entries: number[],
  /**
   * From the network's stop to the outer side of a way out, in walking order towards the door. `stairs`
   * when it climbs to another storey.
   */
  passage?: { length: number; stairs: boolean; lines: [storey: number, points: number[]][] },
]
export type StatsPacket = {
  graph: string
  outline: string
  storeys: Storey[]
  storeyNames: string[]
  buildings: Record<string, string>
  /** One list for each field. Positions are kept as differences, which pack smaller. */
  nodes: { storey: number[]; x: number[]; z: number[]; height: number[] }
  edges: { from: number[]; to: number[]; length: number[]; kind: number[]; via: Record<string, number[]> }
  /** Lower corridors the directions join to the floor above only at a trip's own end. */
  halls: {
    nodes: [first: number, end: number]
    landings: { foot: number; stairs: boolean; upper: number[]; storey: number; length: number; entries: number[] }[]
  }[]
  rooms: StatPlaceRow[]
  others: StatPlaceRow[]
  targets: Record<StatTarget, StatPlaceRow[]>
  /** Positions in `targets.stairs` of those the directions use. */
  openStairs: number[]
  /**
   * Closed rooms: the storey, the room's door stops, its outline, and for a room without a stop the
   * ways from its doors to the floor outside. Outlines and ways are x and z in centimetres, each
   * corner after the first as the change from the last.
   */
  areas: [storey: number, entries: number[], rings: number[][], ways?: number[][]][]
  /** The floor a person can walk on round the hallway lines, by storey: outlines like those of `areas`. */
  open: number[][][]
  /** Positions in `rooms`, by profile and scope (`furthestKey`). */
  furthest: Record<string, [from: number, to: number]>
}
type Within = { building?: string; storey?: Storey }
export const furthestKey = (profile: StatProfile, { building, storey }: Within = {}) =>
  [profile, building ?? '', storey ?? ''].join('/')

export const packDeltas = (values: readonly number[]) => values.map((v, i) => v - (i ? values[i - 1] : 0))
export const unpackDeltas = (values: readonly number[]) => {
  let sum = 0
  return values.map((v) => (sum += v))
}

/** A click may be this far from a hallway line in sight, as across the field house. */
const REACH = 60_000
/** Fewer changes of floor win between walks of the same length, as in the directions. Far below 1 mm. */
const TIE = 1 / 1024

type Point = [x: number, z: number, height: number]
/** `climbs` when a person changes floor just before it. */
type Part = { storey: number; points: Point[]; climbs?: boolean }
/** A way onto the network: what was walked before this node, and how it is drawn. */
interface Start {
  node: number
  length: number
  seconds: number
  floors: number
  lifts: number
  parts: Part[]
}
interface Tree {
  length: Float64Array
  seconds: Float64Array
  floors: Uint8Array
  lifts: Uint8Array
  /** The edge walked to reach each node, or -1 at a start. */
  edge: Int32Array
  start: Int32Array
}
type Arrival = {
  length: number
  seconds: number
  floors: number
  lifts: number
  tree: Tree
  node: number
  /** What follows the network: down to a lower corridor, or up to a door. */
  after: Part[]
}
type Place = { place: StatPlace; row: StatPlaceRow }
/** Everywhere one origin reaches. The second search also rides lifts with an unconfirmed landing. */
interface Reached {
  starts: Start[]
  sure: Tree
  any: () => Tree
  /** The listed place the origin is, or the drawn room it is in. */
  place?: Place
  room?: Area
}
interface Area {
  entries: number[]
  rings: number[][]
  ways: XY[][]
  box: number[]
  size: number
}

const seconds = (length: number) => length / 1000 / statPace.walk
const sooner = (a: Arrival, b?: Arrival) =>
  !b || a.seconds < b.seconds || (a.seconds === b.seconds && a.length < b.length)
const pointsOf = (flat: readonly number[]) =>
  Array.from({ length: flat.length / 3 }, (_, i): Point => [flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]])
const reversed = (parts: readonly Part[]): Part[] =>
  parts.map((part, i) => ({ ...part, points: [...part.points].reverse(), climbs: parts[i + 1]?.climbs })).reverse()

/** The value a share of the way through a sorted list, as a spreadsheet's PERCENTILE gives it. */
function quantile(sorted: readonly number[], share: number) {
  const at = (sorted.length - 1) * share
  const low = sorted[Math.floor(at)]
  return low + (sorted[Math.ceil(at)] - low) * (at % 1)
}

const spans = (points: readonly (readonly number[])[]) =>
  points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0)

/** Whether the line from `a` meets a ring between two shares of its length. */
function crosses(a: readonly number[], b: readonly number[], ring: readonly number[], since: number, until: number) {
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ex = ring[i] - ring[j]
    const ez = ring[i + 1] - ring[j + 1]
    const det = dx * ez - dz * ex
    if (!det) continue
    const x = ring[j] - a[0]
    const z = ring[j + 1] - a[1]
    const t = (x * ez - z * ex) / det
    const s = (x * dz - z * dx) / det
    if (t > since && t < until && s >= 0 && s <= 1) return true
  }
  return false
}
/** Even-odd across all rings, so a courtyard inside a room is outside it. */
function contains(rings: readonly (readonly number[])[], x: number, z: number) {
  let inside = false
  for (const ring of rings)
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
      if (
        ring[i + 1] > z !== ring[j + 1] > z &&
        x < ring[i] + ((z - ring[i + 1]) * (ring[j] - ring[i])) / (ring[j + 1] - ring[i + 1])
      )
        inside = !inside
  return inside
}

/** The closest point of a room's outline, which is where a stop outside the room has its door. */
function closestOn(rings: readonly (readonly number[])[], x: number, z: number): XY {
  let best: XY = [x, z]
  let near = Infinity
  for (const ring of rings)
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const dx = ring[i] - ring[j]
      const dz = ring[i + 1] - ring[j + 1]
      const t = Math.max(0, Math.min(1, ((x - ring[j]) * dx + (z - ring[j + 1]) * dz) / (dx * dx + dz * dz || 1)))
      const at: XY = [ring[j] + t * dx, ring[j + 1] + t * dz]
      const away = Math.hypot(at[0] - x, at[1] - z)
      if (away < near) [near, best] = [away, at]
    }
  return best
}
/** The shortest way between two points of a room that keeps inside its walls, round their corners. */
function within(rings: readonly (readonly number[])[], from: XY, to: XY): XY[] {
  const sees = (a: XY, b: XY) => {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1])
    // Two points a centimetre apart are at one corner. A line may touch the walls at its own ends.
    if (long < 10) return true
    const margin = Math.min(0.4, 20 / long)
    if (rings.some((ring) => crosses(a, b, ring, margin, 1 - margin))) return false
    return contains(rings, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
  }
  if (sees(from, to)) return [from, to]
  // Each corner a little way into the room, so that a walk passes beside the wall.
  const corners = rings.flatMap((ring) =>
    Array.from({ length: ring.length / 2 }, (_, i) => i).flatMap((i): XY[] => {
      const size = ring.length / 2
      const corner = (k: number) => [ring[2 * ((k + size) % size)], ring[2 * ((k + size) % size) + 1]]
      const [x, z] = corner(i)
      const unit = ([u, v]: number[]) => {
        const long = Math.hypot(u - x, v - z) || 1
        return [(u - x) / long, (v - z) / long]
      }
      const [a, b] = [unit(corner(i - 1)), unit(corner(i + 1))]
      const [u, v] = [a[0] + b[0], a[1] + b[1]]
      const long = Math.hypot(u, v)
      // Only a corner that points into the room can be on a shortest way.
      if (long < 0.05) return []
      const at: XY = [x - (u / long) * 50, z - (v / long) * 50]
      return contains(rings, ...at) ? [at] : []
    }),
  )
  const points = [from, to, ...corners]
  const length = points.map((_, i) => (i ? Infinity : 0))
  const before = points.map(() => 0)
  const done = new Set<number>()
  for (;;) {
    let next = -1
    for (let i = 0; i < points.length; i++) if (!done.has(i) && length[i] < (length[next] ?? Infinity)) next = i
    if (next < 0) return [from, to]
    if (next === 1) break
    done.add(next)
    for (let i = 1; i < points.length; i++) {
      const total = length[next] + Math.hypot(points[i][0] - points[next][0], points[i][1] - points[next][1])
      if (done.has(i) || total >= length[i] || !sees(points[next], points[i])) continue
      length[i] = total
      before[i] = next
    }
  }
  const way: XY[] = []
  for (let i = 1; i; i = before[i]) way.unshift(points[i])
  return [from, ...way]
}

/** Without its `furthest` table this also runs in the preparation script, which writes that table. */
export function campusStats(data: StatsPacket): CampusStats & { findFurthest(): StatsPacket['furthest'] } {
  const { storeys, edges, halls } = data
  const count = data.nodes.storey.length
  const node = {
    storey: data.nodes.storey,
    x: unpackDeltas(data.nodes.x),
    z: unpackDeltas(data.nodes.z),
    height: data.nodes.height,
  }
  const rank = storeys.map((s) => (s === 'B' ? 0 : Number(s.at(-1))))
  const from = unpackDeltas(edges.from)
  const to = from.map((n, i) => n + edges.to[i])
  const { length: lengths, kind: kinds, via } = edges
  const at = (n: number): Point => [node.x[n], node.z[n], node.height[n]]
  const climbed = from.map((a, i) => Math.abs(rank[node.storey[a]] - rank[node.storey[to[i]]]))
  const riding = kinds.map((k) => k === LIFT || k === UNCONFIRMED || k === SPORT_LIFT)
  const times = lengths.map((length, i) =>
    riding[i]
      ? statPace.liftWait + statPace.liftStorey * climbed[i]
      : seconds(length) + (kinds[i] === STAIRS ? statPace.stairs * climbed[i] : 0),
  )

  // Each node's edges, in one run of a flat list.
  const offsets = new Int32Array(count + 1)
  for (let e = 0; e < from.length; e++) {
    offsets[from[e] + 1]++
    offsets[to[e] + 1]++
  }
  for (let n = 0; n < count; n++) offsets[n + 1] += offsets[n]
  const links = new Int32Array(from.length * 2)
  const next = offsets.slice()
  for (let e = 0; e < from.length; e++) {
    links[next[from[e]]++] = e
    links[next[to[e]]++] = e
  }

  // The packet names a lift so while its landing is in doubt. One checked since keeps its place in the search,
  // which is the directions' own, and needs no warning.
  const doubtful = data.targets.lift.some(([, , name]) => name.endsWith('not confirmed'))
  const open = (kind: number, profile: StatProfile, unconfirmed: boolean) => {
    if (kind === LEVEL || kind === LIFT) return true
    if (kind === UNCONFIRMED) return unconfirmed
    // The Sport Centre's directions take its stairs unless a person avoids them.
    return kind === SPORT_LIFT ? profile === 'nosteps' : profile === 'walk'
  }

  /** The shortest walk from any of these starts to every node, optionally without leaving a storey. */
  function search(starts: readonly Start[], profile: StatProfile, unconfirmed: boolean, storey?: number): Tree {
    const allowed = statKinds.map((_, kind) => open(kind, profile, unconfirmed))
    const length = new Float64Array(count).fill(Infinity)
    const time = new Float64Array(count)
    const floors = new Uint8Array(count)
    const lifts = new Uint8Array(count)
    const edge = new Int32Array(count).fill(-1)
    const start = new Int32Array(count).fill(-1)
    const heap: number[] = []
    const costs: number[] = []
    function push(n: number, cost: number) {
      let i = heap.length
      while (i > 0) {
        const parent = (i - 1) >> 1
        if (costs[parent] <= cost) break
        heap[i] = heap[parent]
        costs[i] = costs[parent]
        i = parent
      }
      heap[i] = n
      costs[i] = cost
    }
    function take() {
      const n = heap.pop()!
      const cost = costs.pop()!
      const size = heap.length
      let i = 0
      while (2 * i + 1 < size) {
        let child = 2 * i + 1
        if (child + 1 < size && costs[child + 1] < costs[child]) child++
        if (costs[child] >= cost) break
        heap[i] = heap[child]
        costs[i] = costs[child]
        i = child
      }
      if (size) {
        heap[i] = n
        costs[i] = cost
      }
    }
    starts.forEach((s, i) => {
      if (storey !== undefined && node.storey[s.node] !== storey) return
      if (s.length >= length[s.node]) return
      length[s.node] = s.length
      time[s.node] = s.seconds
      floors[s.node] = s.floors
      lifts[s.node] = s.lifts
      start[s.node] = i
      push(s.node, s.length)
    })
    while (heap.length) {
      const n = heap[0]
      const cost = costs[0]
      take()
      if (cost !== length[n]) continue
      for (let i = offsets[n]; i < offsets[n + 1]; i++) {
        const e = links[i]
        if (!allowed[kinds[e]]) continue
        const m = from[e] === n ? to[e] : from[e]
        if (storey !== undefined && node.storey[m] !== storey) continue
        const total = cost + lengths[e] + (climbed[e] ? TIE : 0)
        if (total >= length[m]) continue
        length[m] = total
        // Staying in a lift past a landing is one ride and one wait.
        const boards = riding[e] && !(edge[n] >= 0 && riding[edge[n]])
        time[m] = time[n] + times[e] - (riding[e] && !boards ? statPace.liftWait : 0)
        floors[m] = floors[n] + climbed[e]
        lifts[m] = lifts[n] + Number(boards)
        edge[m] = e
        start[m] = start[n]
        push(m, total)
      }
    }
    return { length, seconds: time, floors, lifts, edge, start }
  }

  const hallOf = (n: number) => halls.find(({ nodes: [first, end] }) => n >= first && n < end)
  const feet = new Map(
    halls.flatMap(({ landings }) =>
      landings.map((landing) => [
        landing,
        search([{ node: landing.foot, length: 0, seconds: 0, floors: 0, lifts: 0, parts: [] }], 'walk', false),
      ]),
    ),
  )
  /**
   * The way up from a lower corridor. The directions take the landing closest on foot, whatever the
   * trip, and never pass through such a corridor on the way elsewhere.
   */
  function climb(starts: readonly Start[], profile: StatProfile): Start[] {
    const hall = starts.length ? hallOf(starts[0].node) : undefined
    let best: { length: number; start: Start; landing: (typeof halls)[number]['landings'][number] } | undefined
    for (const landing of hall?.landings ?? []) {
      if (landing.stairs && profile === 'nosteps') continue
      for (const start of starts) {
        const length = start.length + feet.get(landing)!.length[start.node] + landing.length
        if (length < (best?.length ?? Infinity)) best = { length, start, landing }
      }
    }
    if (!best) return []
    const { length, start, landing } = best
    const added = landing.stairs ? statPace.stairs : statPace.liftWait + statPace.liftStorey
    const parts: Part[] = [
      ...start.parts,
      ...reversed(trace(feet.get(landing)!, start.node)),
      { storey: landing.storey, points: pointsOf(landing.upper), climbs: true },
    ]
    return landing.entries.map((node) => ({
      node,
      length,
      seconds: start.seconds + seconds(length - start.length) + added,
      floors: start.floors + 1,
      lifts: start.lifts + Number(!landing.stairs),
      parts,
    }))
  }

  const polyline = (e: number): Point[] => [at(from[e]), ...pointsOf(via[e] ?? []), at(to[e])]
  function trace(tree: Tree, target: number): Part[] {
    const parts: Part[] = []
    let n = target
    while (tree.edge[n] >= 0) {
      const e = tree.edge[n]
      const before = from[e] === n ? to[e] : from[e]
      if (climbed[e]) {
        // Read backwards, so the last part here is the one walked after this climb.
        if (parts.length) parts[parts.length - 1].climbs = true
      } else {
        const points = polyline(e)
        parts.push({ storey: node.storey[n], points: from[e] === before ? points : points.reverse() })
      }
      n = before
    }
    return parts.reverse()
  }
  /** One line for each stretch on one floor. */
  function draw(parts: readonly Part[]): FloorLine[] {
    const lines: { storey: number; points: Point[] }[] = []
    for (const { storey, points, climbs } of parts) {
      if (!points.length) continue
      const last = lines.at(-1)
      if (last?.storey === storey && !climbs) {
        const [x, z] = last.points.at(-1)!
        const joined = Math.abs(points[0][0] - x) + Math.abs(points[0][1] - z) < 1
        last.points.push(...points.slice(joined ? 1 : 0))
      } else lines.push({ storey, points: [...points] })
    }
    return lines
      .filter((line) => line.points.length > 1)
      .map(({ storey, points }) => ({
        storey: storeys[storey],
        points: points.map(([x, z, h]) => [x / 1000, z / 1000, h / 1000]),
      }))
  }

  const read = (row: StatPlaceRow): Place => {
    const [key, number, name, building, storey, x, z, entries] = row
    const place: StatPlace = {
      key,
      number: number || undefined,
      name,
      building,
      storey: storeys[storey],
      at: [x / 1000, z / 1000],
    }
    // prepare-stats.mjs draws the route 100 mm above the floor. A passage may end on another level.
    const height = node.height[entries[0]]
    if (
      !row[8] &&
      Number.isFinite(height) &&
      entries.every((n) => node.storey[n] === storey && node.height[n] === height)
    ) {
      place.entryHeight = (height - 100) / 1000
    }
    return { row, place }
  }
  const roomList = data.rooms.map(read)
  const otherList = data.others.map(read)
  const rooms = roomList.map((r) => r.place)
  const targetLists = Object.fromEntries(
    Object.entries(data.targets).map(([kind, rows]) => [kind, rows.map(read)]),
  ) as Record<StatTarget, Place[]>
  const openStairs = new Set(data.openStairs)
  targetLists.stairs.forEach(({ place }, i) => (place.inDirections = openStairs.has(i)))

  const passageParts = ({ row }: Place): Part[] =>
    (row[8]?.lines ?? []).map(([storey, points], i) => ({ storey, points: pointsOf(points), climbs: i > 0 }))
  const usable = (place: Place, profile: StatProfile) => !place.row[8]?.stairs || profile === 'walk'
  /** What the way between a place's stop and its door adds. */
  function passage({ row }: Place) {
    const { length = 0, stairs = false } = row[8] ?? {}
    return { length, seconds: seconds(length) + (stairs ? statPace.stairs : 0), floors: Number(stairs) }
  }
  /** Leaving a place by its own doors. */
  const leave = (place: Place): Start[] =>
    place.row[7].map((n) => ({ node: n, ...passage(place), lifts: 0, parts: reversed(passageParts(place)) }))

  // Parts of the network joined without any lift, or with every lift there may be.
  const parted = new Map<string, Int32Array>()
  function partsOf(profile: StatProfile, lifts = false) {
    const key = profile + '/' + lifts
    const kept = parted.get(key)
    if (kept) return kept
    const part = new Int32Array(count).fill(-1)
    for (let first = 0; first < count; first++) {
      if (part[first] >= 0) continue
      const pending = [first]
      part[first] = first
      while (pending.length) {
        const n = pending.pop()!
        for (let i = offsets[n]; i < offsets[n + 1]; i++) {
          const e = links[i]
          const m = from[e] === n ? to[e] : from[e]
          if (part[m] >= 0 || (!lifts && riding[e]) || !open(kinds[e], profile, lifts)) continue
          part[m] = first
          pending.push(m)
        }
      }
    }
    parted.set(key, part)
    return part
  }
  /** Whether every walk from these starts to a way out rides a lift. */
  function needsLift(starts: readonly Start[], { row }: Place, profile: StatProfile) {
    const part = partsOf(profile)
    // The stairs out of a lower corridor count here even where a lift is closer.
    const landings = starts.flatMap((s) => (profile === 'walk' ? (hallOf(s.node)?.landings ?? []) : []))
    const reach = [
      ...starts.filter((s) => !s.lifts).map((s) => s.node),
      ...landings.filter((l) => l.stairs).flatMap((l) => l.entries),
    ]
    return !reach.some((from) => row[7].some((n) => part[n] === part[from]))
  }

  function setOut(starts: Start[], profile: StatProfile, at?: Pick<Reached, 'place' | 'room'>): Reached {
    const all = [...starts, ...climb(starts, profile)]
    let any: Tree | undefined
    return {
      starts: all,
      sure: search(all, profile, false),
      any: () => (any ??= search(all, profile, true)),
      ...at,
    }
  }
  function arrive(tree: Tree, place: Place, profile: StatProfile): Arrival | undefined {
    if (!usable(place, profile)) return undefined
    let best: Arrival | undefined
    for (const n of place.row[7]) {
      if (tree.length[n] >= (best?.length ?? Infinity)) continue
      best = {
        length: tree.length[n],
        seconds: tree.seconds[n],
        floors: tree.floors[n],
        lifts: tree.lifts[n],
        tree,
        node: n,
        after: [],
      }
    }
    // A lower corridor is reached through its own landing.
    if (!best && place.row[7].length && hallOf(place.row[7][0]))
      for (const down of climb(leave(place), profile)) {
        const length = tree.length[down.node] + down.length
        if (length >= (best?.length ?? Infinity)) continue
        best = {
          length,
          seconds: tree.seconds[down.node] + down.seconds,
          floors: tree.floors[down.node] + down.floors,
          lifts: tree.lifts[down.node] + down.lifts,
          tree,
          node: down.node,
          after: reversed(down.parts),
        }
      }
    if (!best) return undefined
    const last = passage(place)
    return {
      ...best,
      length: best.length + last.length,
      seconds: best.seconds + last.seconds,
      floors: best.floors + last.floors,
      after: [...best.after, ...passageParts(place)],
    }
  }
  function walked(
    { starts }: Reached,
    { length, seconds: time, floors, lifts, tree, node: n, after }: Arrival,
  ): StatWalk {
    const start = starts[tree.start[n]]
    return {
      metres: Math.round(length) / 1000,
      seconds: time,
      floors,
      lifts,
      line: draw([...start.parts, ...trace(tree, n), ...after]),
    }
  }

  // Closed rooms with the box round each, and the level hallway lines, by storey.
  const outline = (steps: readonly number[]) => {
    const last = [0, 0]
    return steps.map((v, i) => (last[i % 2] += v) * 10)
  }
  const areas = storeys.map((_, storey) =>
    data.areas
      .filter((area) => area[0] === storey)
      .map(([, entries, outlines, ways = []]): Area => {
        const rings = outlines.map(outline)
        const xs = rings.flatMap((ring) => ring.filter((_, i) => i % 2 === 0))
        const zs = rings.flatMap((ring) => ring.filter((_, i) => i % 2 === 1))
        const box = [xs, zs].flatMap((v) => [Math.min(...v), Math.max(...v)])
        return {
          entries,
          rings,
          ways: ways.map((way) => {
            const flat = outline(way)
            return Array.from({ length: flat.length / 2 }, (_, i): XY => [flat[2 * i], flat[2 * i + 1]])
          }),
          box,
          size: (box[1] - box[0]) * (box[3] - box[2]),
        }
      }),
  )
  const floorsOpen = data.open.map((rings) => rings.map(outline))
  const hallways = storeys.map((_, storey) =>
    from.flatMap((a, e) => (kinds[e] === LEVEL && !climbed[e] && node.storey[a] === storey ? [e] : [])),
  )

  const areaAt = (storey: number, x: number, z: number) =>
    areas[storey]
      .filter(({ box: [x0, x1, z0, z1], rings }) => x >= x0 && x <= x1 && z >= z0 && z <= z1 && contains(rings, x, z))
      .sort((a, b) => Number(!a.entries.length) - Number(!b.entries.length) || a.size - b.size)[0] as Area | undefined

  /** Across open floor to the closest hallway line in sight. */
  function toHallway(storey: number, before: readonly XY[]): Start[] | undefined {
    const [x, z] = before[before.length - 1]
    const walkedBefore = spans(before)
    const near: { e: number; i: number; foot: Point; away: number; points: Point[] }[] = []
    for (const e of hallways[storey]) {
      const points = polyline(e)
      let best: (typeof near)[number] | undefined
      for (let i = 1; i < points.length; i++) {
        const [ax, az, ah] = points[i - 1]
        const dx = points[i][0] - ax
        const dz = points[i][1] - az
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
        const foot: Point = [ax + t * dx, az + t * dz, ah + t * (points[i][2] - ah)]
        const away = Math.hypot(foot[0] - x, foot[1] - z)
        if (away <= REACH && away < (best?.away ?? Infinity)) best = { e, i, foot, away, points }
      }
      if (best) near.push(best)
    }
    near.sort((a, b) => a.away - b.away)
    const found = near.find(({ foot, away }) => {
      // A line may end in a doorway, so its last 10 cm do not count as crossing a wall.
      const until = 1 - 100 / (away || 1)
      return !floorsOpen[storey].some((ring) => crosses([x, z], foot, ring, 0, until))
    })
    if (!found) return undefined
    const { e, i, foot, away, points } = found
    const scale = lengths[e] / (spans(points) || 1)
    const start = (n: number, line: Point[]): Start => {
      const length = walkedBefore + away + spans(line) * scale
      return {
        node: n,
        length: Math.round(length),
        seconds: seconds(length),
        floors: 0,
        lifts: 0,
        parts: [{ storey, points: [...before.map(([u, v]): Point => [u, v, foot[2]]), ...line] }],
      }
    }
    return [start(from[e], [foot, ...points.slice(0, i).reverse()]), start(to[e], [foot, ...points.slice(i)])]
  }

  /** Onto the network from a point: by the room's own door, or across open floor to the closest line. */
  function join(storey: number, x: number, z: number, room = areaAt(storey, x, z)): Start[] | undefined {
    if (!room) return contains(floorsOpen[storey], x, z) ? toHallway(storey, [[x, z]]) : undefined
    if (room.entries.length)
      return room.entries.map((n): Start => {
        const stop: XY = [node.x[n], node.z[n]]
        const door = contains(room.rings, ...stop) ? stop : closestOn(room.rings, ...stop)
        const way = within(room.rings, [x, z], door)
        if (door !== stop) way.push(stop)
        const length = spans(way)
        return {
          node: n,
          length: Math.round(length),
          seconds: seconds(length),
          floors: 0,
          lifts: 0,
          parts: [{ storey, points: way.map(([u, v]): Point => [u, v, node.height[n]]) }],
        }
      })
    // A room without a stop of its own, by whichever of its doors opens on a hallway.
    const starts = room.ways.flatMap(
      (way) => toHallway(storey, [...within(room.rings, [x, z], way[0]), ...way.slice(1)]) ?? [],
    )
    return starts.length ? starts : undefined
  }

  const listed = [...roomList, ...otherList, ...Object.values(targetLists).flat()]
  /**
   * The place whose own position this is. The drawing leaves some listed rooms without an outline, so
   * there a point `beside` the position will do.
   */
  function placeAt(storey: number, x: number, z: number, beside = 0) {
    let best: Place | undefined
    let near = beside
    for (const place of listed) {
      const away = Math.hypot(place.row[5] - x, place.row[6] - z)
      if (place.row[4] === storey && away <= near && (!best || away < near)) [best, near] = [place, away]
    }
    return best
  }
  // The page asks for every kind of target from one point, so its search is kept until the next point.
  let last: { key: string; reached?: Reached } | undefined
  function originOf(point: StatPoint, profile: StatProfile) {
    const storey = storeys.indexOf(point.storey)
    const [x, z] = point.at.map((m) => Math.round(m * 1000))
    const key = [storey, x, z, profile].join()
    if (last?.key === key) return last.reached
    if (storey < 0 || !Number.isFinite(x + z)) return undefined
    const room = areaAt(storey, x, z)
    // A room's own position on the map stands for the room, whose walk starts at its door.
    let place = placeAt(storey, x, z)
    let starts = place ? leave(place) : join(storey, x, z, room)
    if (!starts && !room) {
      place = placeAt(storey, x, z, 1000)
      starts = place && leave(place)
    }
    // A door at the foot of a flight is on the network, but nothing can be reached from it without steps.
    if (starts?.length && place && !usable(place, profile)) starts = []
    else if (!starts?.length) starts = undefined
    last = { key, reached: starts && setOut(starts, profile, { place, room }) }
    return last.reached
  }

  // A field search starts at the target. Measure between its actual endpoints: the room's
  // chosen stop and, for a way out, the outer end of the passage. Map labels can be many
  // metres away from those points. Keep the winning start to avoid a search per room.
  function straightMetres(start: Start, arrival: Arrival) {
    const [x, z] = start.parts[0]?.points[0] ?? at(start.node)
    const [u, v] = arrival.after.at(-1)?.points.at(-1) ?? at(arrival.node)
    return Math.hypot(x - u, z - v) / 1000
  }

  const fields = new Map<string, readonly RoomStat[]>()
  function field(kind: StatTarget, profile: StatProfile) {
    const key = kind + '/' + profile
    const kept = fields.get(key)
    if (kept) return kept
    // One search from each target, since the closest is the quickest of the shortest walks. They are
    // the same both ways.
    type Match = { target: Place; arrival: Arrival; start: Start; unconfirmed: boolean }
    const best = roomList.map((): Match | undefined => undefined)
    const second = kind === 'washroom' || kind === 'exit' ? best.slice() : undefined
    for (const unconfirmed of [false, true]) {
      // As in nearest(), a fallback search only runs for a room with no first choice.
      const left = roomList.flatMap((room, i) => (best[i] ? [] : [{ room, i }]))
      for (const target of left.length ? targetLists[kind] : []) {
        if (!usable(target, profile)) continue
        const own = leave(target)
        const all = [...own, ...climb(own, profile)]
        // Almost every room still left is in a part that no lift joins either.
        const part = partsOf(profile, true)
        const joined = new Set(all.map((s) => part[s.node]))
        const worth = ({ row }: Place) => row[7].some((n) => joined.has(part[n]) || hallOf(n))
        if (!all.length || (unconfirmed && !left.some(({ room }) => worth(room)))) continue
        const tree = search(all, profile, unconfirmed)
        for (const { room, i } of left) {
          const arrival = arrive(tree, room, profile)
          if (!arrival) continue
          // A target is visited once per pass. Keep the two quickest in the same order as the map.
          const first = sooner(arrival, best[i]?.arrival)
          const slot = first ? best : second
          if (!slot || (!first && !sooner(arrival, slot[i]?.arrival))) continue
          if (first && second) second[i] = best[i]
          slot[i] = { target, arrival, start: all[tree.start[arrival.node]], unconfirmed }
        }
      }
    }
    const stats = roomList.map((room, i): RoomStat => {
      const found = best[i]
      if (!found) return { room: room.place }
      const { length, seconds, floors, lifts } = found.arrival
      const other = second?.[i]
      return {
        room: room.place,
        metres: Math.round(length) / 1000,
        seconds,
        floors,
        lifts,
        nearest: found.target.place,
        ...(other && {
          next: {
            place: other.target.place,
            metres: Math.round(other.arrival.length) / 1000,
            seconds: other.arrival.seconds,
            floors: other.arrival.floors,
            lifts: other.arrival.lifts,
            ...(other.unconfirmed && doubtful && { unconfirmedLift: true }),
          },
        }),
        ...(floors === 0 &&
          room.place.storey === found.target.place.storey && {
            straightMetres: straightMetres(found.start, found.arrival),
          }),
        ...(found.unconfirmed && doubtful && { unconfirmedLift: true }),
        ...(kind === 'exit' && {
          needsLift: needsLift([...leave(room), ...climb(leave(room), profile)], found.target, profile),
        }),
      }
    })
    fields.set(key, stats)
    return stats
  }

  function pairs(profile: StatProfile, storey?: number) {
    // Every room against every other. Used by the preparation script, not by the page.
    const all = roomList.map((r) => (storey === undefined || r.row[4] === storey ? r : undefined))
    return all.map((room) => {
      if (!room?.row[7].length) return undefined
      const starts = leave(room)
      const tree = storey === undefined ? setOut(starts, profile).sure : search(starts, profile, false, storey)
      return Float64Array.from(all, (other) => {
        if (!other || other === room) return NaN
        if (storey === undefined) return arrive(tree, other, profile)?.length ?? NaN
        const length = Math.min(...other.row[7].map((n) => tree.length[n]))
        return Number.isFinite(length) ? length : NaN
      })
    })
  }

  const plans = new Map<Storey, XY[][]>()
  return {
    rooms,
    others: otherList.map((r) => r.place),
    levelLinks(storey) {
      const kept = plans.get(storey)
      if (kept) return kept
      const links = hallways[storeys.indexOf(storey)] ?? []
      const lines = links.map((e) => polyline(e).map(([x, z]): XY => [x / 1000, z / 1000]))
      plans.set(storey, lines)
      return lines
    },
    targets: (kind) => targetLists[kind].map((t) => t.place),
    nearest(point, kind, profile, most = 3) {
      const reached = originOf(point, profile)
      if (!reached) return undefined
      const storey = storeys.indexOf(point.storey)
      // The place a person is in is not a place to go to. Inside a washroom, the closest is the next one.
      const others = targetLists[kind].filter(({ row }) => {
        if (row === reached.place?.row) return false
        if (kind !== 'washroom' || row[4] !== storey || !reached.room) return true
        // Sport Centre and laboratory washrooms are placed at their doors.
        const shares = reached.room.entries.length === 1 && row[7].includes(reached.room.entries[0])
        return !contains(reached.room.rings, row[5], row[6]) && !(shares && !row[0].startsWith('rm-'))
      })
      const walks = (tree: Tree) =>
        others.flatMap((target) => {
          const arrival = arrive(tree, target, profile)
          return arrival ? [{ target, arrival }] : []
        })
      const sure = walks(reached.sure)
      const found = sure.length ? sure : walks(reached.any())
      return found
        .sort((a, b) => a.arrival.seconds - b.arrival.seconds || a.arrival.length - b.arrival.length)
        .slice(0, most)
        .map(
          ({ target, arrival }): Nearest => ({
            ...walked(reached, arrival),
            place: target.place,
            ...(!sure.length && doubtful && { unconfirmedLift: true }),
            ...(kind === 'exit' && { needsLift: needsLift(reached.starts, target, profile) }),
          }),
        )
    },
    closest(point, profile) {
      const reached = originOf(point, profile)
      let best: { target: Place; arrival: Arrival } | undefined
      for (const target of reached ? [...roomList, ...targetLists.washroom] : []) {
        if (storeys[target.row[4]] !== point.storey) continue
        const arrival = arrive(reached!.sure, target, profile)
        if (arrival && arrival.length < (best?.arrival.length ?? Infinity)) best = { target, arrival }
      }
      return best && { ...walked(reached!, best.arrival), place: best.target.place }
    },
    walk(from, to, profile) {
      const place = listed.find(
        ({ row, place }) =>
          row[0] === to.key && place.storey === to.storey && place.at[0] === to.at[0] && place.at[1] === to.at[1],
      )
      const reached = place && originOf(from, profile)
      const arrival = reached && arrive(reached.sure, place, profile)
      return arrival && walked(reached, arrival)
    },
    field,
    group(kind, profile, by) {
      const groups = new Map<string, RoomStat[]>()
      for (const stat of field(kind, profile)) {
        const id = stat.room[by]
        const group = groups.get(id)
        if (group) group.push(stat)
        else groups.set(id, [stat])
      }
      const order = by === 'building' ? Object.keys(data.buildings).sort() : storeys
      return order.flatMap((id): GroupStat[] => {
        const group = groups.get(id) ?? []
        const sorted = group.filter((s) => s.metres !== undefined).sort((a, b) => a.metres! - b.metres!)
        // With no walk to measure there is no median. The rooms still count as not reached in `field`.
        if (!sorted.length) return []
        const metres = sorted.map((s) => s.metres!)
        return [
          {
            id,
            label: by === 'building' ? data.buildings[id] : data.storeyNames[storeys.indexOf(id as Storey)],
            rooms: group.length,
            reached: sorted.length,
            targets: targetLists[kind].filter(({ place }) => place[by] === id).length,
            median: quantile(metres, 0.5),
            mean: metres.reduce((sum, m) => sum + m, 0) / metres.length,
            p90: quantile(metres, 0.9),
            furthest: sorted[sorted.length - 1],
          },
        ]
      })
    },
    furthest(profile, within): FurthestPair | undefined {
      const pair = data.furthest[furthestKey(profile, within)]
      if (!pair) return undefined
      const [a, b] = pair.map((i) => roomList[i])
      const reached = setOut(leave(a), profile)
      const arrival = arrive(reached.sure, b, profile)
      return arrival && { ...walked(reached, arrival), from: a.place, to: b.place }
    },
    findFurthest() {
      const table: StatsPacket['furthest'] = {}
      for (const profile of ['walk', 'nosteps'] as const) {
        const best = new Map<string, number>()
        const consider = (length: number, a: number, b: number, scope: Within) => {
          const key = furthestKey(profile, scope)
          if (length <= (best.get(key) ?? 0)) return
          best.set(key, length)
          table[key] = [a, b]
        }
        const whole = pairs(profile)
        whole.forEach((row, a) => row?.forEach((length, b) => Number.isNaN(length) && (row[b] = whole[b]?.[a] ?? NaN)))
        whole.forEach((row, a) =>
          row?.forEach((length, b) => {
            if (b <= a || Number.isNaN(length)) return
            consider(length, a, b, {})
            if (rooms[a].building === rooms[b].building) consider(length, a, b, { building: rooms[a].building })
          }),
        )
        storeys.forEach((id, storey) =>
          pairs(profile, storey).forEach((row, a) =>
            row?.forEach((length, b) => {
              // Only where the walk that keeps to the storey is the shortest walk there is.
              if (b <= a || Number.isNaN(length) || length - whole[a]![b] > 0.5) return
              consider(length, a, b, { storey: id })
              const { building } = rooms[a]
              if (building === rooms[b].building) consider(length, a, b, { building, storey: id })
            }),
          ),
        )
      }
      return table
    },
  }
}

/** A packet made for another drawing or graph is refused. */
export function readStatsPacket(bytes: Uint8Array, manifest: { revision: string; outline: string }): StatsPacket {
  const data: StatsPacket = JSON.parse(strFromU8(gunzipSync(bytes)))
  if (data.graph !== manifest.revision || data.outline !== manifest.outline)
    throw Error('The walking statistics do not match this campus drawing.')
  return data
}
export const readCampusStats = (...packet: Parameters<typeof readStatsPacket>) =>
  campusStats(readStatsPacket(...packet))
