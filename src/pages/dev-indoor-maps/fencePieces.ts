/**
 * A fence round an outdoor area (`closed-areas.json`), standing on the ground post by post, with its gates.
 * No DOM, and the numbers that a check of the file needs too.
 */
import type { AreaFence, ClosedArea } from './campusRules'
import type { StandingThing } from './standing'
import { bar, GREY, slab, STEEL, TIMBER, type Piece, type RGB, type Vector, type XY } from './solids'

const METRE_LAT = 111_300
const RADIANS = Math.PI / 180
/** Between the posts, at most. */
export const SPAN = 3
/** The wires of a real mesh are 5 cm apart. Drawn so, it would be a grey wall from any distance. */
const MESH = 0.45
const WIRE = 0.022
const [POST, GATEPOST] = [0.08, 0.13]

const eastNorth = (from: XY, to: XY): XY => [
  (to[0] - from[0]) * METRE_LAT * Math.cos(from[1] * RADIANS),
  (to[1] - from[1]) * METRE_LAT,
]
const between = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** Where each side starts. An open fence has none from the last corner back to the first. */
const sidesOf = (ring: readonly XY[], open = false) => (open ? ring.slice(0, -1) : ring)

/** The closest place on a fence to a point: which side, how far along it in metres, and the side's length. */
export function onFence(ring: readonly XY[], at: XY, open = false) {
  let best: { side: number; along: number; length: number; away: number } | undefined
  sidesOf(ring, open).forEach((from, side) => {
    const [dx, dy] = eastNorth(from, ring[(side + 1) % ring.length])
    const [px, py] = eastNorth(from, at)
    const length = Math.hypot(dx, dy)
    if (!length) return
    const along = Math.max(0, Math.min(length, (px * dx + py * dy) / length))
    const away = Math.hypot(px - (dx * along) / length, py - (dy * along) / length)
    if (!best || away < best.away) best = { side, along, length, away }
  })
  return best!
}
/** That place as a longitude and latitude. */
export function ontoFence(ring: readonly XY[], at: XY, open = false): XY {
  const { side, along, length } = onFence(ring, at, open)
  return between(ring[side], ring[(side + 1) % ring.length], along / length)
}
/** So many metres further along the fence, round its corners. An open one stops at its ends. */
export function alongFence(ring: readonly XY[], at: XY, metres: number, open = false): XY {
  const lengths = sidesOf(ring, open).map((a, i) => Math.hypot(...eastNorth(a, ring[(i + 1) % ring.length])))
  const all = lengths.reduce((sum, n) => sum + n, 0)
  const here = onFence(ring, at, open)
  let left = lengths.slice(0, here.side).reduce((sum, n) => sum + n, 0) + here.along + metres
  left = open ? Math.max(0, Math.min(all, left)) : ((left % all) + all) % all
  let side = 0
  while (side < lengths.length - 1 && left > lengths[side]) left -= lengths[side++]
  return between(ring[side], ring[(side + 1) % ring.length], left / lengths[side])
}
/** The middle of the longest side, where a new gate starts. */
export function middleOfFence(ring: readonly XY[], open = false): XY {
  const sides = sidesOf(ring, open).map((a, i) => [a, ring[(i + 1) % ring.length]] as const)
  const long = ([a, b]: (typeof sides)[number]) => Math.hypot(...eastNorth(a, b))
  const [a, b] = sides.reduce((best, side) => (long(side) > long(best) ? side : best))
  return between(a, b, 0.5)
}

type Stretch = { from: XY; to: XY; gate: boolean }
/** The fence from post to post, with each gate in one piece. A gate is cut off at the corners. */
export function stretches({ ring, fence }: Pick<ClosedArea, 'ring'> & { fence: AreaFence }): Stretch[] {
  const gates = (fence.gates ?? []).map(({ at, width }) => ({ ...onFence(ring, at, fence.open), width }))
  return sidesOf(ring, fence.open).flatMap((a, side) => {
    const b = ring[(side + 1) % ring.length]
    const length = Math.hypot(...eastNorth(a, b))
    const out: Stretch[] = []
    let done = 0
    const put = (to: number, gate: boolean) => {
      const parts = gate ? 1 : Math.max(1, Math.ceil((to - done) / SPAN - 1e-6))
      const spot = (i: number) => between(a, b, (done + ((to - done) * i) / parts) / length)
      if (to - done > 0.02) for (let i = 0; i < parts; i++) out.push({ from: spot(i), to: spot(i + 1), gate })
      done = Math.max(done, to)
    }
    for (const { along, width } of gates.filter((g) => g.side === side).sort((p, q) => p.along - q.along)) {
      put(Math.max(done, along - width / 2), false)
      put(Math.max(done, Math.min(length, along + width / 2)), true)
    }
    put(length, false)
    return out
  })
}

type Panel = { across: (metres: number, up: number) => Vector; long: number; low: number; high: number }
const strip = (add: Piece, a: Vector, b: Vector, up: Vector, colour: RGB) =>
  slab(add, [a, b, [b[0] + up[0], b[1] + up[1], b[2] + up[2]], [a[0] + up[0], a[1] + up[1], a[2] + up[2]]], colour)

/** Wires both ways at 45 degrees, cut at the edges of the panel. */
function mesh(add: Piece, { across, long, low, high }: Panel, colour: RGB) {
  const tall = high - low
  for (const lean of [1, -1])
    for (let c = -tall + MESH / 2; c < long; c += MESH) {
      const [from, to] = [Math.max(0, c), Math.min(long, c + tall)]
      if (to - from < 0.05) continue
      const up = (x: number) => (lean > 0 ? low + x - c : high - (x - c))
      strip(add, across(from, up(from)), across(to, up(to)), [0, 0, WIRE * Math.SQRT2], colour)
    }
}
const kinds: Record<AreaFence['kind'], { posts: RGB; panel: (add: Piece, panel: Panel) => void }> = {
  mesh: {
    posts: GREY,
    panel(add, panel) {
      const { across, long, low, high } = panel
      for (const up of [high, low + 0.04]) bar(add, across(0, up), across(long, up), 0.05, 0.05, GREY)
      mesh(add, panel, GREY)
    },
  },
  rails: {
    posts: STEEL,
    panel(add, { across, long, high }) {
      for (const share of [1, 0.66, 0.33])
        bar(add, across(0, high * share), across(long, high * share), 0.05, 0.06, STEEL)
    },
  },
  boards: {
    posts: TIMBER,
    panel(add, { across, long, low, high }) {
      bar(add, across(0, high), across(long, high), 0.04, high - low, TIMBER)
    },
  },
}

export type FencedArea = ClosedArea & { fence: AreaFence }
export const isFenced = (area: ClosedArea): area is FencedArea => !!area.fence

export function fenceThing(area: FencedArea): StandingThing {
  const parts = stretches(area)
  const { height, kind } = area.fence
  const { posts, panel } = kinds[kind]
  const key = (at: XY) => at.map((n) => n.toFixed(8)).join(' ')
  const place = new Map<string, number>()
  const places: XY[] = []
  for (const { from, to } of parts)
    for (const at of [from, to])
      if (!place.has(key(at))) {
        place.set(key(at), places.length)
        places.push(at)
      }
  const byGate = new Set(parts.filter((p) => p.gate).flatMap((p) => [key(p.from), key(p.to)]))
  return {
    places,
    draw(start, grounds, buried) {
      places.forEach((at, i) => {
        const gate = byGate.has(key(at))
        const [wide, top] = gate ? [GATEPOST, height + 0.35] : [POST, height + 0.06]
        bar(start(at, grounds[i]), [-wide / 2, 0, top], [wide / 2, 0, top], wide, top + buried, posts)
      })
      for (const { from, to, gate } of parts) {
        const [near, far] = [from, to].map((at) => grounds[place.get(key(at))!])
        const add = start(from, near)
        const [east, north] = eastNorth(from, to)
        const long = Math.hypot(east, north)
        const at = (metres: number, up: number): Vector => {
          const t = metres / long
          return [east * t, north * t, up + (far - near) * t]
        }
        if (!gate) {
          panel(add, { across: at, long, low: 0.05, high: height })
          continue
        }
        // Two leaves that meet in the middle, or one across a way in for people on foot.
        const leaves = long > 2.5 ? 2 : 1
        const each = long / leaves
        for (let i = 0; i < leaves; i++) {
          const [a, b] = [i * each + 0.1, (i + 1) * each - 0.05]
          const across = (metres: number, up: number) => at(a + metres, up)
          panel(add, { across, long: b - a, low: 0.12, high: height })
          for (const x of [a, b]) bar(add, at(x - 0.03, height), at(x + 0.03, height), 0.05, height - 0.12, posts)
        }
      }
    },
  }
}
