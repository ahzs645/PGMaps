/**
 * The doorways as the floors draw them: each one's own line from jamb to jamb. A door that is shut is coloured
 * along that line, so what turns red is the door itself. In the drawings' metres, x and z. No DOM.
 */
import type { IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import type { XZ } from './areaShape'
import type { FloorDetails } from './roomAreas'

/** One doorway, from one jamb to the other. */
export type Opening = readonly [XZ, XZ]
/** A doorway and the height of its sill, in metres above the floor drawing's zero. */
export interface Doorway {
  line: Opening
  sill: number
}

/** The drawing's own colours for a doorway's plate and for an outside door. */
const [SILL, LEAF] = [0x9ecbf1, 0x83b9eb]
/** Narrower than any door, or wider than any row of them. */
const [LEAST, MOST] = [0.5, 12]

/** The visitor draws a doorway as a plate of two triangles, from one side of the wall to the other. */
function plates(drawing: IndoorDrawing, deepThresholds: readonly number[] = []): Doorway[] {
  const deep = new Set(deepThresholds)
  const { positions: p, colors, indices } = drawing
  const found: Doorway[] = []
  for (let i = 0; i + 5 < indices.length; i += 3) {
    const [a, b, c, again, d, last] = Array.from(indices.subarray(i, i + 6), (n) => n * 3)
    if (colourAt(colors, a) !== SILL) continue
    if (c !== again || a !== last || [b, c, d].some((j) => p[j + 1] !== p[a + 1])) continue
    const length = (j: number) => Math.hypot(p[j] - p[a], p[j + 2] - p[a + 2])
    // The way through is the short side of a plate, but for the recesses that are deeper than their doors.
    const through = length(b) < length(d) !== deep.has(i) ? b : d
    const along = through === b ? d : b
    const middle = (j: number, k: number): XZ => [(p[j] + p[k]) / 2, (p[j + 2] + p[k + 2]) / 2]
    found.push({ line: [middle(a, through), middle(along, c)], sill: p[a + 1] })
    i += 3
  }
  return found
}
const colourAt = (colors: ArrayLike<number>, i: number) => (colors[i] << 16) | (colors[i + 1] << 8) | colors[i + 2]

/** Doors to the outside are solid leaves in a colour of their own. Those that touch are one doorway. */
function leaves({ positions: p, colors, indices }: IndoorDrawing): Doorway[] {
  const parent = new Map<string, string>()
  const root = (key: string): string => {
    let at = key
    while (parent.get(at) !== at) at = parent.get(at)!
    parent.set(key, at)
    return at
  }
  const corners = new Map<string, XZ>()
  const feet = new Map<string, number>()
  for (let i = 0; i < indices.length; i += 3) {
    if (colourAt(colors, indices[i] * 3) !== LEAF) continue
    const keys = Array.from(indices.subarray(i, i + 3), (n) => {
      const at: XZ = [p[n * 3], p[n * 3 + 2]]
      const key = at.map((v) => Math.round(v * 50)).join()
      if (!parent.has(key)) parent.set(key, key)
      corners.set(key, at)
      feet.set(key, Math.min(feet.get(key) ?? Infinity, p[n * 3 + 1]))
      return key
    })
    for (const key of keys.slice(1)) parent.set(root(key), root(keys[0]))
  }
  const groups = new Map<string, { points: XZ[]; sill: number }>()
  for (const [key, at] of corners) {
    const group = groups.get(root(key)) ?? { points: [], sill: Infinity }
    groups.set(root(key), group)
    group.points.push(at)
    group.sill = Math.min(group.sill, feet.get(key)!)
  }
  return [...groups.values()].flatMap(({ points, sill }) => {
    const line = longest(points)
    return line ? [{ line, sill }] : []
  })
}
/** The line down the middle of a long thin shape. */
function longest(points: readonly XZ[]): Opening | undefined {
  let far: [XZ, XZ, number] | undefined
  for (const [i, a] of points.entries())
    for (const b of points.slice(i + 1)) {
      const metres = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (!far || metres > far[2]) far = [a, b, metres]
    }
  if (!far || !far[2]) return undefined
  // The farthest two are opposite corners, so turn from that diagonal to the side it leans on.
  let best: { line: Opening; depth: number } | undefined
  const sides = points.map((b) => [b[0] - far[0][0], b[1] - far[0][1]]).filter(([x, y]) => Math.hypot(x, y) > LEAST)
  for (const [x, y] of sides) {
    const size = Math.hypot(x, y)
    const [dx, dz] = [x / size, y / size]
    const along = points.map(([u, v]) => u * dx + v * dz)
    const across = points.map(([u, v]) => v * dx - u * dz)
    const [from, to, near, off] = [Math.min(...along), Math.max(...along), Math.min(...across), Math.max(...across)]
    const middle = (near + off) / 2
    const at = (t: number): XZ => [t * dx - middle * dz, t * dz + middle * dx]
    if (!best || off - near < best.depth) best = { line: [at(from), at(to)], depth: off - near }
  }
  return best && best.depth < 0.6 ? best.line : undefined
}

/**
 * Every doorway drawn on one of the main building's floors. The cutaway's heights are from Floor 1's slab, which is
 * `slab` metres above this drawing's zero.
 */
export function mainDoorways(drawing: IndoorDrawing & { details?: FloorDetails }, slab = 0): Doorway[] {
  const { details } = drawing
  const found = new Map<string, Doorway>()
  const cutaway = details?.mesh
  const raised = (doorways: Doorway[]) => doorways.map(({ line, sill }) => ({ line, sill: sill + slab }))
  for (const doorway of [
    ...plates(drawing, details?.deepThresholds),
    ...raised(cutaway ? plates(cutaway) : []),
    ...leaves(drawing),
    ...raised(cutaway ? leaves(cutaway) : []),
  ]) {
    const { line } = doorway
    const width = Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1])
    // A plate has an upper cap and a lower one.
    const key = line
      .map((end) => end.map((n) => n.toFixed(1)).join())
      .sort()
      .join()
    if (width > LEAST && width < MOST && !found.has(key)) found.set(key, doorway)
  }
  return [...found.values()]
}
export const mainOpenings = (drawing: Parameters<typeof mainDoorways>[0]): Opening[] =>
  mainDoorways(drawing).map(({ line }) => line)

/** A plan's doors are upright panels, each of two triangles from jamb to jamb. */
export const panelOpenings = (doors: readonly number[]): Opening[] =>
  Array.from({ length: Math.floor(doors.length / 18) }, (_, i): Opening => {
    const [x, , z, u, , v] = doors.slice(i * 18, i * 18 + 6)
    return [
      [x, z],
      [u, v],
    ]
  }).filter(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1]) > LEAST)

function away([x, z]: XZ, [[ax, az], [bx, bz]]: Opening) {
  const [dx, dz] = [bx - ax, bz - az]
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
  return Math.hypot(x - ax - t * dx, z - az - t * dz)
}
/** The doorway at a place, if one is drawn within `reach` metres of it. */
export function openingAt(openings: readonly Opening[], at: XZ, reach = 1.2): Opening | undefined {
  let best: Opening | undefined
  for (const opening of openings) {
    const metres = away(at, opening)
    if (metres <= reach) [best, reach] = [opening, metres]
  }
  return best
}
