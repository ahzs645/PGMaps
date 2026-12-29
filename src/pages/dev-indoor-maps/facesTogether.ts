/**
 * Finds the faces of a drawing that lie in one place and are made of different things. The graphics card draws the
 * nearer of two faces, and where neither is nearer the winner changes with every small move of the camera: the wall
 * flickers between the two. `facesTogether.test.ts` looks at the outside of every building with it.
 */
type V = readonly [number, number, number]
type Triangle = readonly [V, V, V]
export interface Together {
  /** The two triangles, by number. */
  pair: [number, number]
  /** The middle of what they share, how large that is and how far apart they are there. */
  at: V
  /** Places all over it. */
  over: V[]
  area: number
  gap: number
}

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const along = (a: V, b: V, far: number): V => [a[0] + b[0] * far, a[1] + b[1] * far, a[2] + b[2] * far]

/** Closer than this, in metres, two faces flicker from the distances that the campus is seen from. */
const GAP = 0.003
/** Faces that turn from each other by more than about a degree only cross. */
const PARALLEL = 0.9985
/** Smaller than this, in square metres, is the corner of a frame. */
const LEAST = 0.03
/** How far apart the places are that are looked at, in metres. */
const SPACED = 0.6
/** The side of the boxes that the triangles are sorted into, in metres. */
const BOX = 2

/** The part of a triangle, seen square on, that another covers. */
function shared(own: Triangle, normal: V, other: Triangle) {
  let points: V[] = other.map((p) => along(p, normal, -dot(sub(p, own[0]), normal)))
  for (let k = 0; k < 3 && points.length; k++) {
    const [from, to] = [own[k], own[(k + 1) % 3]]
    const inwards = cross(normal, sub(to, from))
    const off = (p: V) => dot(sub(p, from), inwards)
    points = points.flatMap((p, i) => {
      const next = points[(i + 1) % points.length]
      const [a, b] = [off(p), off(next)]
      const cut = a >= 0 !== b >= 0 ? [along(p, sub(next, p), a / (a - b))] : []
      return a >= 0 ? [p, ...cut] : cut
    })
  }
  let sum: V = [0, 0, 0]
  let middle: V = [0, 0, 0]
  for (let i = 1; i + 1 < points.length; i++) {
    const part = cross(sub(points[i], points[0]), sub(points[i + 1], points[0]))
    const size = dot(part, normal)
    sum = along(sum, part, 1)
    for (const p of [points[0], points[i], points[i + 1]]) middle = along(middle, p, size / 3)
  }
  const twice = dot(sum, normal)
  // Negative where the two look opposite ways.
  const at = twice ? along([0, 0, 0], middle, 1 / twice) : middle
  // All over it, as the middle alone can be behind something, but not in its corners, where an eye can stand past the end.
  const over = [at]
  for (let i = 1; i + 1 < points.length; i++) {
    const [u, v] = [sub(points[i], points[0]), sub(points[i + 1], points[0])]
    const steps = Math.min(16, Math.ceil(Math.max(Math.hypot(...u), Math.hypot(...v)) / SPACED))
    for (let j = 0; j < steps; j++)
      for (let k = 0; j + k < steps; k++) {
        const place = along(along(points[0], u, (j + 1 / 3) / steps), v, (k + 1 / 3) / steps)
        over.push(along(place, sub(at, place), 0.06))
      }
  }
  return { area: Math.abs(twice) / 2, at, over }
}

/** A number for each box, of a campus up to 8 km wide. */
const boxAt = (x: number, y: number, z: number) => ((x + 2048) * 4096 + z + 2048) * 4096 + y + 2048

/** Triangles by the boxes they touch. */
function boxes(triangles: readonly Triangle[]) {
  const found = new Map<number, number[]>()
  const range = (t: Triangle, axis: number, more: number) => [
    Math.floor((Math.min(t[0][axis], t[1][axis], t[2][axis]) - more) / BOX),
    Math.floor((Math.max(t[0][axis], t[1][axis], t[2][axis]) + more) / BOX),
  ]
  triangles.forEach((t, i) => {
    const [[x0, x1], [y0, y1], [z0, z1]] = [0, 1, 2].map((axis) => range(t, axis, GAP))
    const normal = cross(sub(t[1], t[0]), sub(t[2], t[0]))
    const size = Math.hypot(...normal)
    if (!size) return
    // Only the boxes that its plane goes through.
    const reach = ((Math.abs(normal[0]) + Math.abs(normal[1]) + Math.abs(normal[2])) * BOX) / 2 + size * GAP
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (let z = z0; z <= z1; z++) {
          const middle: V = [(x + 0.5) * BOX, (y + 0.5) * BOX, (z + 0.5) * BOX]
          if (Math.abs(dot(sub(middle, t[0]), normal)) > reach) continue
          const key = boxAt(x, y, z)
          const list = found.get(key)
          if (list) list.push(i)
          else found.set(key, [i])
        }
  })
  return found
}

/** Every pair of faces of different `kind` in one place, whether or not anyone can see it. */
export function facesTogether(triangles: readonly Triangle[], kind: (i: number) => string | number): Together[] {
  const normals = triangles.map((t) => {
    const n = cross(sub(t[1], t[0]), sub(t[2], t[0]))
    return along([0, 0, 0], n, 1 / (Math.hypot(...n) || 1))
  })
  const done = new Set<number>()
  const out: Together[] = []
  for (const list of boxes(triangles).values())
    for (let k = 1; k < list.length; k++)
      for (let m = 0; m < k; m++) {
        const [i, j] = [list[m], list[k]]
        if (Math.abs(dot(normals[i], normals[j])) < PARALLEL || kind(i) === kind(j)) continue
        if (Math.min(...triangles[j].map((p) => Math.abs(dot(sub(p, triangles[i][0]), normals[i])))) > GAP) continue
        const key = i * triangles.length + j
        if (done.has(key)) continue
        done.add(key)
        const { area, at, over } = shared(triangles[i], normals[i], triangles[j])
        if (area < LEAST) continue
        const gap = Math.abs(dot(sub(at, triangles[j][0]), normals[j]))
        if (gap <= GAP) out.push({ pair: [i, j], at, over, area, gap })
      }
  return out
}

/** How far off the faces an eye is put, in metres: less than the thinnest board, and more than `GAP`. */
const OFF = 0.004
/** As far as a wall in front is looked for, in metres. */
const FAR = 60
/** A ray along the seam of two triangles does not get between them. */
const EDGE = 1e-4
/** Whether a ray from a place meets no face before it is over the highest roof. */
function clear(triangles: readonly Triangle[], sorted: ReadonlyMap<number, number[]>, from: V, way: V, top: number) {
  // Every box on the way in turn: how far to the next one on each axis, and from one to the one after it.
  const at = from.map((v) => Math.floor(v / BOX))
  const step = way.map((v) => BOX / Math.abs(v))
  const next = from.map((v, k) => (way[k] > 0 ? (at[k] + 1) * BOX - v : v - at[k] * BOX) / Math.abs(way[k]))
  for (let gone = 0; gone < FAR; ) {
    if (at[1] * BOX > top) return true
    const key = boxAt(at[0], at[1], at[2])
    const axis = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2
    gone = next[axis]
    next[axis] += step[axis]
    at[axis] += Math.sign(way[axis])
    for (const i of sorted.get(key) ?? []) {
      const [a, b, c] = triangles[i]
      const [u, v] = [sub(b, a), sub(c, a)]
      const p = cross(way, v)
      const size = dot(u, p)
      if (Math.abs(size) < 1e-9) continue
      const t = sub(from, a)
      const x = dot(t, p) / size
      const q = cross(t, u)
      const y = dot(way, q) / size
      if (x >= -EDGE && y >= -EDGE && x + y <= 1 + EDGE && dot(v, q) / size > 0) return false
    }
  }
  return true
}

/** Ways to look at campus from: all round, from near the ground to straight above. */
const ways = [10, 35, 65].flatMap((up, ring) =>
  Array.from({ length: 10 }, (_, i): V => {
    const [turn, rise] = [((i + ring / 3) * Math.PI) / 5, (up * Math.PI) / 180]
    return [Math.cos(turn) * Math.cos(rise), Math.sin(rise), Math.sin(turn) * Math.cos(rise)]
  }),
)

/** The ones that a camera over the campus can see, from either side. What is shut in between two walls is no fault. */
export function seenTogether(triangles: readonly Triangle[], found: readonly Together[]) {
  const sorted = boxes(triangles)
  const top = triangles.reduce((most, t) => Math.max(most, t[0][1], t[1][1], t[2][1]), -Infinity)
  return found.filter(({ over, pair: [i] }) => {
    const [a, b, c] = triangles[i]
    const n = cross(sub(b, a), sub(c, a))
    const normal = along([0, 0, 0], n, 1 / Math.hypot(...n))
    return ways.some((way) => {
      const side = dot(way, normal)
      return (
        Math.abs(side) > 0.1 &&
        over.some((at) => clear(triangles, sorted, along(at, normal, Math.sign(side) * OFF), way, top))
      )
    })
  })
}
