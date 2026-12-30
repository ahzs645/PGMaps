/**
 * The lines that a drawn thing is told by: where two faces meet at an angle, or one ends. No DOM.
 *
 * The buildings' faces are cut into triangles that do not share their corners: a long wall ends on one side where three
 * short ones begin. So an edge counts as inside a flat face as far as edges of faces like its own lie along it, and only
 * the rest of it is a line.
 */

/** Faces turned less than this from each other are one, by the cosine: 20 degrees, as the photo match has it. */
const ALIKE = Math.cos((20 * Math.PI) / 180)
/** Metres: two edges this near to one line are on it. */
const NEAR = 0.012
/** Buckets of space for finding what lies along an edge. */
const CELL = 2

type Edge = { a: number[]; b: number[]; along: number[]; long: number; normal: number[] }

const minus = (a: readonly number[], b: readonly number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Six numbers a line, its two ends. `p` has nine numbers a triangle. Lines shorter than `least` metres are left out. */
export function creases(p: ArrayLike<number>, least = 0.08): Float32Array {
  const edges: Edge[] = []
  for (let i = 0; i < p.length; i += 9) {
    const corners = [0, 3, 6].map((k) => [p[i + k], p[i + k + 1], p[i + k + 2]])
    const [u, v] = [minus(corners[1], corners[0]), minus(corners[2], corners[0])]
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const size = Math.hypot(...normal)
    if (!(size > 1e-6)) continue
    const unit = normal.map((n) => n / size)
    corners.forEach((a, k) => {
      const b = corners[(k + 1) % 3]
      const way = minus(b, a)
      const long = Math.hypot(...way)
      if (long > 0.005) edges.push({ a, b, along: way.map((w) => w / long), long, normal: unit })
    })
  }
  const cells = new Map<string, number[]>()
  const cellsOf = ({ a, along, long }: Edge) => {
    const keys = new Set<string>()
    const steps = Math.ceil(long / (CELL / 2))
    for (let s = 0; s <= steps; s++) {
      const t = (long * s) / steps
      keys.add([0, 1, 2].map((k) => Math.floor((a[k] + along[k] * t) / CELL + 1e-6)).join())
    }
    return keys
  }
  const places = edges.map(cellsOf)
  places.forEach((keys, i) => {
    for (const key of keys) cells.set(key, [...(cells.get(key) ?? []), i])
  })
  const out: number[] = []
  const drawn = new Set<string>()
  const beside = new Int32Array(edges.length).fill(-1)
  edges.forEach(({ a, along, long, normal }, i) => {
    if (long < least) return
    /** The lengths of it that are inside a face. */
    const inside: [number, number][] = []
    for (const key of places[i])
      for (const j of cells.get(key)!) {
        if (j === i || beside[j] === i) continue
        beside[j] = i
        const other = edges[j]
        if (other.normal === normal) continue
        if (Math.abs(dot(along, other.along)) < 0.999 || Math.abs(dot(normal, other.normal)) < ALIKE) continue
        const [from, to] = [minus(other.a, a), minus(other.b, a)].map((d) => ({ d, t: dot(d, along) }))
        const off = ({ d, t }: { d: number[]; t: number }) => Math.hypot(...d.map((v, k) => v - along[k] * t))
        if (off(from) > NEAR || off(to) > NEAR) continue
        const span: [number, number] = [Math.min(from.t, to.t), Math.max(from.t, to.t)]
        if (span[1] > 0.001 && span[0] < long - 0.001) inside.push(span)
      }
    inside.sort((x, y) => x[0] - y[0])
    let at = 0
    const keep = (from: number, to: number) => {
      if (to - from < least) return
      const ends = [from, to].map((t) => a.map((v, k) => v + along[k] * t))
      const key = ends.map((end) => end.map((v) => Math.round(v * 50)).join()).sort().join('|') // prettier-ignore
      if (drawn.has(key)) return
      drawn.add(key)
      out.push(...ends[0], ...ends[1])
    }
    for (const [from, to] of inside) {
      if (from > at) keep(at, from)
      at = Math.max(at, to)
    }
    if (at < long) keep(at, long)
  })
  return Float32Array.from(out)
}

/** The most that a drawn curve turns from one of its straight pieces to the next, by the cosine: 12 degrees. */
const BENDS = Math.cos((12 * Math.PI) / 180)

/**
 * The lines of at least `least` metres, as `creases` gives them. A curve is drawn as many short straight pieces, so it
 * is measured whole: pieces that run on from each other with hardly a turn are one line. Pieces shorter than `piece`
 * metres are left out first.
 */
export function longCreases(p: ArrayLike<number>, least: number, piece = 0.15): number[][][] {
  const all = creases(p, piece)
  const long: number[][][] = []
  const short: { ends: [number[], number[]]; along: number[]; size: number }[] = []
  for (let i = 0; i < all.length; i += 6) {
    const ends: [number[], number[]] = [[...all.subarray(i, i + 3)], [...all.subarray(i + 3, i + 6)]]
    const way = minus(ends[1], ends[0])
    const size = Math.hypot(...way)
    if (size >= least) long.push(ends)
    else short.push({ ends, along: way.map((w) => w / size), size })
  }
  const keyOf = (end: readonly number[]) => end.map((v) => Math.round(v * 100)).join()
  const at = new Map<string, number[]>()
  short.forEach(({ ends }, i) => {
    for (const end of ends) at.set(keyOf(end), [...(at.get(keyOf(end)) ?? []), i])
  })
  const used = new Set<number>()
  /** The pieces' ends from `from` on, always the straightest way. */
  const follow = (from: number[], heading: number[]) => {
    const line: number[][] = []
    let size = 0
    for (;;) {
      let next: { i: number; to: number[]; along: number[]; turn: number } | undefined
      for (const i of at.get(keyOf(from)) ?? []) {
        if (used.has(i)) continue
        const { ends, along } = short[i]
        const back = keyOf(ends[1]) === keyOf(from)
        const way = back ? along.map((w) => -w) : along
        const turn = dot(way, heading)
        if (turn >= BENDS && turn > (next?.turn ?? -1)) next = { i, to: ends[back ? 0 : 1], along: way, turn }
      }
      if (!next) return { line, size }
      used.add(next.i)
      line.push(next.to)
      size += short[next.i].size
      from = next.to
      heading = next.along
    }
  }
  short.forEach(({ ends: [a, b], along, size }, i) => {
    if (used.has(i)) return
    used.add(i)
    const on = follow(b, along)
    const back = follow(
      a,
      along.map((w) => -w),
    )
    if (size + on.size + back.size >= least) long.push([...back.line.reverse(), a, b, ...on.line])
  })
  return long
}
