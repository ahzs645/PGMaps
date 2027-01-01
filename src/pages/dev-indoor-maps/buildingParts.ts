/**
 * What an open floor leaves standing. No DOM and no map.
 *
 * The joined buildings are divided into parts, each with the floors that it has. On the floor that is open, a part that
 * has it is cut there and shows its rooms. A part without it stays whole, roof and all, as someone outside sees it. That
 * is the whole rule, for every floor. The basement leaves all but the Library, 09 and 10 standing.
 *
 * `inParts` divides the closed exterior's triangles once. The GPU then picks by part, so no floor needs a copy.
 */
import basement from './basement-slab.json'
import type { Floor } from './campus'
import { floorColours, type DisplayStorey, type Frame } from './mapFloors'
import { turned } from './shellSurfaces'

/** A flat convex area of the main plan. */
export type Area = readonly (readonly [x: number, z: number])[]

export interface BuildingPart {
  id: string
  /** The floors that it has rooms or halls on. */
  floors: readonly Floor[]
  /** Where it is. A place in the areas of several is the first one's. */
  areas: readonly Area[]
}

/** The last one has every place that no other has. */
export const buildingParts: readonly BuildingPart[] = [
  {
    // The way from 08 to 10.
    id: '08-10',
    floors: ['1', '2'],
    areas: [
      [
        [-20.3, -148.3],
        [-12.2, -145.9],
        [-4, -140],
        [-4, -132.2],
        [-19, -133.3],
      ],
      [
        [-12.3, -133],
        [-9.4, -133],
        [-9.4, -127.5],
        [-10.7, -127.5],
      ],
    ],
  },
  {
    // The bridge from 04 to 08. On Floor 1 it would hang between two open buildings.
    id: '04-08',
    floors: ['1', '2', '3'],
    areas: [
      [
        [-34.6, -68.3],
        [-11.7, -74.7],
        [-10.8, -71],
        [-33.3, -64.5],
      ],
    ],
  },
  {
    // The Winter Garden is two storeys high, with the upper entrances of its lecture theatres on Floor 2.
    id: '07-agora',
    floors: ['1', '2'],
    areas: [
      [
        [-33, 46.5],
        [-4, 40.8],
        [18, 55],
        [6.5, 95],
        [2.8, 98.3],
        [-17, 101.5],
      ],
    ],
  },
  {
    id: '07-dining',
    floors: ['1'],
    areas: [
      [
        [40, 60],
        [88, 60],
        [88, 97],
        [66, 100.8],
        [40, 104],
      ],
    ],
  },
  {
    // The Library's lower roofs, to the east.
    id: '05-low',
    floors: ['B', '1', '2'],
    areas: [
      [
        [78.3, -16.5],
        [90, -13.5],
        [80, 26],
        [67.5, 22.5],
      ],
    ],
  },
  {
    id: '05-east',
    floors: ['B', '1', '2', '3'],
    areas: [
      [
        [74.2, -26],
        [83, -23.5],
        [70, 24.5],
        [61.2, 21.4],
      ],
    ],
  },
  {
    // The north end of 06, over the stair and the lift that go up to it from Floor 1 of 07.
    id: '06-north',
    floors: ['1', '2', '3'],
    areas: [
      [
        [3.2, 97.9],
        [7.8, 94.4],
        [16.2, 104.9],
        [9.6, 109],
        [1, 103.8],
      ],
    ],
  },
  {
    // It stands on the upper ground, beside the edge of Floor 1.
    id: '06',
    floors: ['2', '3'],
    areas: [
      [
        [-95, 104],
        [1, 103.8],
        [17, 113],
        [17, 175],
        [-95, 175],
      ],
    ],
  },
  {
    id: '05',
    floors: ['B', '1', '2', '3', '4'],
    areas: [
      [
        [26.4, 19.5],
        [37.9, -36],
        [41, -50.5],
        [44, -56],
        [52, -54],
        [100, -36],
        [100, 30],
        [66, 29.5],
        [48, 27.2],
      ],
    ],
  },
  {
    id: '09',
    floors: ['B', '1', '2'],
    areas: [
      [
        [22, -100],
        [32, -103],
        [78, -112],
        [95, -95],
        [90, -72],
        [38.5, -58.8],
        [34.2, -59.2],
        [27.2, -76],
      ],
    ],
  },
  {
    id: '10',
    floors: ['B', '1', '2', '3', '4'],
    areas: [
      [
        [-45, -220],
        [60, -220],
        [60, -140],
        [-45, -141.8],
      ],
    ],
  },
  {
    id: '08',
    floors: ['1', '2', '3', '4'],
    areas: [
      [
        [-31.5, -132.5],
        [-2, -141],
        [21, -62.5],
        [11, -54.9],
        [-6.5, -54.9],
      ],
    ],
  },
  {
    id: '04',
    floors: ['1', '2', '3', '4'],
    areas: [
      [
        [-53, -57],
        [-36, -69],
        [-26.8, -66.8],
        [-13.5, -20.5],
        [-13.3, -10],
        [-17, 0],
        [-36, 1],
        [-48.5, -3.5],
      ],
      [
        [-36, -2],
        [-17, -2],
        [-8.2, 37.4],
        [-11, 41],
        [-25, 42],
      ],
    ],
  },
  {
    id: '03',
    floors: ['1', '2', '3', '4'],
    areas: [
      [
        [32.5, 121],
        [42.5, 110.2],
        [69.5, 102.1],
        [84, 185],
        [45, 188],
        [30, 142],
      ],
      // Where its walls stand out, to the north and the east.
      [
        [46.2, 107.6],
        [56.2, 104.5],
        [57.4, 108],
        [47, 111],
      ],
      [
        [68, 103],
        [71.8, 103.6],
        [76.4, 119.4],
        [71, 122],
      ],
    ],
  },
  { id: '07', floors: ['1', '2'], areas: [] },
]

interface Region {
  part: number
  /** `a x + b z + c`, in metres and positive inside. */
  planes: (readonly [a: number, b: number, c: number])[]
  box: readonly [x0: number, z0: number, x1: number, z1: number]
}
const regions: Region[] = buildingParts.flatMap(({ areas }, part) =>
  areas.map((area) => {
    const way = turned(area.map((p) => [...p]))
    const planes = area.map(([ax, az], i) => {
      const [bx, bz] = area[(i + 1) % area.length]
      const run = Math.hypot(bx - ax, bz - az)
      const [a, b] = [(way * (az - bz)) / run, (way * (bx - ax)) / run]
      return [a, b, -(a * ax + b * az)] as const
    })
    const [xs, zs] = [area.map(([x]) => x), area.map(([, z]) => z)]
    return { part, planes, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] as const }
  }),
)
const rest = buildingParts.length - 1

/** The part at a place of the main plan, by its number. */
export function partAt(x: number, z: number) {
  for (const { part, planes, box } of regions)
    if (x > box[0] && z > box[1] && x < box[2] && z < box[3] && planes.every(([a, b, c]) => a * x + b * z + c > 0))
      return part
  return rest
}

/** The parts that stand whole while a floor is open. Floor 5, the developer drawing, is over Floor 4. */
export function standsWhole(part: number, storey: DisplayStorey) {
  const floor = storey === '5' ? '4' : storey
  return !buildingParts[part].floors.includes(floor as Floor)
}

/** The closed exterior by parts. */
export interface PartedShell {
  /** Six numbers a corner, as `shellVertices` writes them, and `extra` with its three. */
  vertices: Float32Array
  extra?: Float32Array
  /** A number for each corner. From `ends` on, they are the closed sides between two parts. */
  groups: Uint8Array
  ends: number
  /** The groups to draw above the cut, one bit each. */
  whole: (storey: DisplayStorey) => number
  /** The same places in the list as were asked for, such as where its walls end. */
  marks: number[]
}

/** A plain grey for the closed sides and the slab, which fits both looks. */
const grey = (value: number, dark: boolean) =>
  [...floorColours(Uint8Array.of(value, value, value - 3), dark)].map((c) => c / 255)
/** A triangle this far over a border at most is not cut. */
const OVER = 0.02
/** Flatter than this, a face is a roof, and what it covers is closed where it is cut. */
const ROOF = 0.3

const STOREYS: readonly Floor[] = ['B', '1', '2', '3', '4']

type Corner = number[]
/** Cuts a flat shape by a plane, whose distances from its corners are given. */
function cutBy(shape: Corner[], off: (p: Corner) => number): [Corner[], Corner[]] {
  const away = shape.map(off)
  if (away.every((d) => d >= -OVER)) return [shape, []]
  if (away.every((d) => d <= OVER)) return [[], shape]
  const parts: [Corner[], Corner[]] = [[], []]
  shape.forEach((p, i) => {
    const j = (i + 1) % shape.length
    if (away[i] >= 0) parts[0].push(p)
    if (away[i] <= 0) parts[1].push(p)
    if (away[i] * away[j] >= 0) return
    const t = away[i] / (away[i] - away[j])
    const cross = p.map((v, k) => v + (shape[j][k] - v) * t)
    parts[0].push(cross)
    parts[1].push(cross)
  })
  return parts
}

/**
 * Divides the triangles of the closed exterior among the parts, and cuts those that reach into two. Where a roof is cut,
 * a wall closes the part that stays whole while the one beside it is open. `foot` is how far down that goes, in metres
 * above the datum. `marks` are corner numbers to keep track of; the closed sides come after the first.
 */
export function inParts(
  vertices: Float32Array,
  frame: Frame,
  foot: number,
  marks: readonly number[],
  extra?: Float32Array,
  dark = false,
): PartedShell {
  const side = grey(0xb8, dark)
  const count = vertices.length / 18
  const [ax, ay] = frame.put(1, 0, 0)
  const [ox, oy] = frame.put(0, 0, 0)
  const [bx, by] = frame.put(0, 1, 0)
  const [ux, uy, vx, vy] = [ax - ox, ay - oy, bx - ox, by - oy]
  const size = ux * vy - uy * vx
  const planX = (x: number, y: number) => ((x - ox) * vy - (y - oy) * vx) / size
  const planZ = (x: number, y: number) => ((y - oy) * ux - (x - ox) * uy) / size

  const owner = new Uint8Array(count)
  /** What takes the place of a triangle that is cut. */
  const cut = new Map<number, { shape: Corner[]; part: number }[]>()
  /** The floors that one of two parts has and the other not. Pairs with the same ones share a group: there are 32. */
  const between: string[] = []
  const sides: { corners: Corner[]; pair: number }[] = []
  const pairOf = (a: number, b: number) => {
    const own = STOREYS.filter((floor) => standsWhole(a, floor) !== standsWhole(b, floor)).join()
    const found = between.indexOf(own)
    return found < 0 ? between.push(own) - 1 : found
  }
  const px = [0, 0, 0]
  const pz = [0, 0, 0]
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      const at = 18 * i + 6 * k
      px[k] = planX(vertices[at], vertices[at + 1])
      pz[k] = planZ(vertices[at], vertices[at + 1])
    }
    const [x0, x1] = [Math.min(px[0], px[1], px[2]), Math.max(px[0], px[1], px[2])]
    const [z0, z1] = [Math.min(pz[0], pz[1], pz[2]), Math.max(pz[0], pz[1], pz[2])]
    owner[i] = rest
    const over: Region[] = []
    for (const region of regions) {
      const { box, planes, part } = region
      if (x1 < box[0] || x0 > box[2] || z1 < box[1] || z0 > box[3]) continue
      let inside = true
      let outside = false
      for (const [a, b, c] of planes) {
        const d0 = a * px[0] + b * pz[0] + c
        const d1 = a * px[1] + b * pz[1] + c
        const d2 = a * px[2] + b * pz[2] + c
        if (d0 < -OVER || d1 < -OVER || d2 < -OVER) inside = false
        if (d0 <= OVER && d1 <= OVER && d2 <= OVER) {
          outside = true
          break
        }
      }
      if (outside) continue
      if (inside) {
        if (over.length) over.push(region)
        else owner[i] = part
        break
      }
      over.push(region)
    }
    if (!over.length) continue

    // Each corner has its own numbers, then the pattern's, then its place in the plan.
    const triangle = [0, 1, 2].map((k) => [
      ...vertices.subarray(18 * i + 6 * k, 18 * i + 6 * k + 6),
      ...(extra ? extra.subarray(9 * i + 3 * k, 9 * i + 3 * k + 3) : [0, 0, 0]),
      px[k],
      pz[k],
    ])
    const [p, q, r] = triangle
    const [e, f] = [q, r].map((to) => [to[9] - p[9], (to[2] - p[2]) / frame.metre, to[10] - p[10]])
    const up = e[2] * f[0] - e[0] * f[2]
    const roof = Math.abs(up) > ROOF * Math.hypot(e[1] * f[2] - e[2] * f[1], up, e[0] * f[1] - e[1] * f[0])
    let left: Corner[][] = [triangle]
    const pieces: { shape: Corner[]; part: number }[] = []
    for (const { planes, part } of over) {
      const next: Corner[][] = []
      for (const whole of left) {
        let shape = whole
        const off: Corner[][] = []
        const edges: { a: number; b: number; c: number }[] = []
        for (const [a, b, c] of planes) {
          const [inner, outer] = cutBy(shape, (at) => a * at[9] + b * at[10] + c)
          if (outer.length > 2) off.push(outer)
          if (outer.length > 2 && inner.length > 2) edges.push({ a, b, c })
          shape = inner
          if (shape.length < 3) break
        }
        if (shape.length < 3) {
          next.push(whole)
          continue
        }
        pieces.push({ shape, part })
        next.push(...off)
        if (!roof) continue
        for (const { a, b, c } of edges)
          shape.forEach((from, k) => {
            const to = shape[(k + 1) % shape.length]
            if (Math.abs(a * from[9] + b * from[10] + c) > 1e-6 || Math.abs(a * to[9] + b * to[10] + c) > 1e-6) return
            if (Math.hypot(to[9] - from[9], to[10] - from[10]) < 0.05) return
            const beside = partAt((from[9] + to[9]) / 2 - 0.05 * a, (from[10] + to[10]) / 2 - 0.05 * b)
            if (STOREYS.some((floor) => standsWhole(beside, floor) !== standsWhole(part, floor)))
              sides.push({ corners: [from, to], pair: pairOf(part, beside) })
          })
      }
      left = next
      if (!left.length) break
    }
    pieces.push(...left.map((shape) => ({ shape, part: rest })))
    if (pieces.length === 1) owner[i] = pieces[0].part
    else cut.set(i, pieces)
  }

  let more = 6 * sides.length
  for (const pieces of cut.values()) more += pieces.reduce((sum, { shape }) => sum + 3 * (shape.length - 2), -3)
  const total = 3 * count + more
  const out = new Float32Array(6 * total)
  const pattern = extra && new Float32Array(3 * total)
  const groups = new Uint8Array(total)
  const moved: number[] = []
  let at = 0
  const put = (corner: ArrayLike<number>, group: number) => {
    for (let k = 0; k < 6; k++) out[6 * at + k] = corner[k]
    if (pattern) for (let k = 0; k < 3; k++) pattern[3 * at + k] = corner[6 + k]
    groups[at++] = group
  }
  const close = () => {
    for (const { corners, pair } of sides) {
      const [from, to] = corners.map((p) => [p[0], p[1], p[2], ...side, 0, 0, 0])
      const [below, beyond] = [from, to].map((p) => p.map((v, k) => (k === 2 ? foot * frame.metre : v)))
      for (const corner of [from, to, beyond, from, beyond, below]) put(corner, buildingParts.length + pair)
    }
  }
  // They go down into the ground, which hides that as it does the foot of the walls: before what is drawn over it.
  let run = 0
  const copy = (end: number) => {
    out.set(vertices.subarray(18 * run, 18 * end), 6 * at)
    if (extra && pattern) pattern.set(extra.subarray(9 * run, 9 * end), 3 * at)
    for (let i = run; i < end; i++, at += 3) groups.fill(owner[i], at, at + 3)
    run = end
  }
  let mark = 0
  for (let i = 0; i <= count; i++) {
    while (mark < marks.length && marks[mark] <= 3 * i) {
      copy(i)
      moved.push(at)
      if (!mark++) close()
    }
    const pieces = cut.get(i)
    if (!pieces) continue
    copy(i)
    for (const { shape, part } of pieces)
      for (let k = 1; k + 1 < shape.length; k++)
        for (const corner of [shape[0], shape[k], shape[k + 1]]) put(corner, part)
    run = i + 1
  }
  copy(count)
  return {
    vertices: out,
    extra: pattern,
    groups,
    ends: buildingParts.length,
    marks: moved,
    whole(storey) {
      let bits = 0
      buildingParts.forEach((_, part) => {
        if (standsWhole(part, storey)) bits |= 1 << part
      })
      between.forEach((own, k) => {
        if (own.split(',').includes(storey === '5' ? '4' : storey)) bits |= 1 << (buildingParts.length + k)
      })
      return bits >>> 0
    },
  }
}

/** The floor under or round an open one that is smaller than its building, as a plain slab of triangles in decimetres:
 * `basement-slab.json` is Floor 1 round the basement's rooms, and `lab-slab.json` Level 1 of Building 11 under Level 2.
 * Without it, the grass of the map shows there. */
export function plainSlab(frame: Frame, dark: boolean, height: number, slab: readonly number[][] = basement) {
  const tint = grey(0xd7, dark)
  const out = new Float32Array(slab.length * 18)
  slab.forEach((triangle, i) => {
    for (let k = 0; k < 3; k++) {
      frame.write(out, 18 * i + 6 * k, triangle[2 * k] / 10, triangle[2 * k + 1] / 10, height)
      out.set(tint, 18 * i + 6 * k + 3)
    }
  })
  return out
}

/**
 * The roofs, decks and walls under the cut of a floor, of the parts that it opens. They are on the map already, and hide
 * what stands below or behind them, like the steps under the canopy of the loading bay on Floor 2.
 */
export function shellUnder(
  { vertices, groups, whole }: Pick<PartedShell, 'vertices' | 'groups' | 'whole'>,
  storey: DisplayStorey,
  /** The cut, and how far down to move them all, both in the vertices' own height. */
  to: number,
  under: number,
) {
  const bits = whole(storey)
  const out: number[] = []
  for (let i = 0; i < groups.length; i += 3) {
    if ((bits >>> groups[i]) & 1) continue
    const [ax, ay, az, , , , bx, by, bz, , , , cx, cy, cz] = vertices.subarray(6 * i, 6 * i + 18)
    if (Math.min(az, bz, cz) >= to) continue
    const low = (height: number) => Math.min(height, to) - under
    out.push(ax, ay, low(az), 0, 0, 0, bx, by, low(bz), 0, 0, 0, cx, cy, low(cz), 0, 0, 0)
  }
  return Float32Array.from(out)
}

/** What of the closed exterior stands over the cut on a floor, for the floor to stay behind it. */
export function standingWhole(
  { vertices, groups, whole }: Pick<PartedShell, 'vertices' | 'groups' | 'whole'>,
  storey: DisplayStorey,
  /** The cut, in the vertices' own height. */
  from: number,
) {
  const bits = whole(storey)
  const shown = (i: number) =>
    (bits >>> groups[i]) & 1 && Math.max(vertices[6 * i + 2], vertices[6 * i + 8], vertices[6 * i + 14]) > from
  let count = 0
  for (let i = 0; i < groups.length; i += 3) if (shown(i)) count++
  const out = new Float32Array(18 * count)
  let at = 0
  for (let i = 0; i < groups.length; i += 3)
    if (shown(i)) {
      out.set(vertices.subarray(6 * i, 6 * i + 18), at)
      at += 18
    }
  return out
}
