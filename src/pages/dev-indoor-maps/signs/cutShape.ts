/** Cuts a flat shape into triangles by its ears, hollows and all. No DOM. */
export type Spot = [right: number, up: number]
/** A flat piece of something painted, without its colour. */
export interface Patch {
  outline: Spot[]
  holes?: Spot[][]
}

const cross = (a: Spot, b: Spot, c: Spot) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const same = (a: Spot, b: Spot) => a[0] === b[0] && a[1] === b[1]
/** Twice the area, positive when the corners run anticlockwise. */
export const turning = (ring: readonly Spot[]) =>
  ring.reduce((sum, [x, y], i) => {
    const [u, v] = ring[(i + 1) % ring.length]
    return sum + x * v - u * y
  }, 0)
const run = (ring: readonly Spot[], anticlockwise: boolean) =>
  turning(ring) > 0 === anticlockwise ? [...ring] : [...ring].reverse()

/** Whether two lines cross anywhere but at a shared end. */
function crosses(a: Spot, b: Spot, c: Spot, d: Spot) {
  if (same(a, c) || same(a, d) || same(b, c) || same(b, d)) return false
  return cross(a, b, c) > 0 !== cross(a, b, d) > 0 && cross(c, d, a) > 0 !== cross(c, d, b) > 0
}

/** One ring with a cut to each hollow, so that it has none. */
function opened(outline: readonly Spot[], holes: readonly (readonly Spot[])[]): Spot[] {
  let ring = run(outline, true)
  // The one furthest right first: a cut to it cannot pass through another.
  const right = (hole: readonly Spot[]) => Math.max(...hole.map(([x]) => x))
  const left = [...holes].sort((a, b) => right(b) - right(a))
  left.forEach((hole, k) => {
    const inner = run(hole, false)
    const walls = [ring, ...left.slice(k)].flatMap((r) => r.map((p, i): [Spot, Spot] => [p, r[(i + 1) % r.length]]))
    const from = inner.findIndex(([x]) => x === right(hole))
    const start = inner[from]
    const ways = ring
      .map((p, i) => ({ i, far: Math.hypot(p[0] - start[0], p[1] - start[1]) }))
      .sort((a, b) => a.far - b.far)
    const to = ways.find(({ i }) => !walls.some(([c, d]) => crosses(ring[i], start, c, d)))?.i ?? ways[0].i
    ring = [...ring.slice(0, to + 1), ...inner.slice(from), ...inner.slice(0, from + 1), ...ring.slice(to)]
  })
  return ring
}

/** The corners of each triangle, one after the other. */
export function cutShape(outline: readonly Spot[], holes: readonly (readonly Spot[])[] = []): Spot[] {
  const ring = opened(outline, holes)
  const left = ring.map((_, i) => i)
  const out: Spot[] = []
  while (left.length > 3) {
    const n = left.length
    let ear = left.findIndex((b, i) => {
      const [p, q, r] = [ring[left[(i + n - 1) % n]], ring[b], ring[left[(i + 1) % n]]]
      if (cross(p, q, r) <= 1e-10) return false
      return !left.some((k) => {
        const s = ring[k]
        if (same(s, p) || same(s, q) || same(s, r)) return false
        return cross(p, q, s) >= 0 && cross(q, r, s) >= 0 && cross(r, p, s) >= 0
      })
    })
    // Corners in one line leave no ear, and take up no room.
    if (ear < 0) ear = 0
    const [p, q, r] = [ring[left[(ear + n - 1) % n]], ring[left[ear]], ring[left[(ear + 1) % n]]]
    if (Math.abs(cross(p, q, r)) > 1e-10) out.push(p, q, r)
    left.splice(ear, 1)
  }
  if (left.length === 3) out.push(...left.map((i) => ring[i]))
  return out
}
