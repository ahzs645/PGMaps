/**
 * The campus's closed buildings in their real materials: the "Real materials" choice of the Basemap menu.
 *
 * `building-materials.json` is the whole choice: a palette, and which part of which building has what. A part is
 * found by where it is and by what the drawing's own colours say it is, never by its number in the file, so the
 * exterior can be prepared again. Loaded only when the choice is made. No DOM and no map.
 */
import type { SurfacePattern } from '@/lib/geo/sceneLayers'
import type { Outline } from './campus'
import data from './building-materials.json'
import { bayColours } from './loadingBay'
import { RAISED_FLOOR, type Venue } from './mapFloors'
import { materialPatterns, patternShader, type MaterialPattern } from './materialPatterns'

type XY = [number, number]
/** What a face of the exterior is. `edge` is the rim of a roof or a slab, and `inside` what shows of the
 * rooms. The last three are the loading bay's: its roll-up doors, the metal
 * round it and what is painted yellow. */
export type SurfaceKind =
  | 'wall'
  | 'edge'
  | 'roof'
  | 'slope'
  | 'deck'
  | 'glass'
  | 'skylight'
  | 'frame'
  | 'rail'
  | 'stair'
  | 'inside'
  | 'gate'
  | 'cladding'
  | 'guard'
export type Side = 'north' | 'east' | 'south' | 'west'

export interface Material {
  name: string
  light: string
  dark: string
  pattern: MaterialPattern
  /** Metres across and up of one board, block, sheet or stone. */
  size?: number[]
  /** How strongly the pattern shows, 1 as it is. */
  strength?: number
}
interface Part {
  on: SurfaceKind[]
  material: string
  /** Metres above Floor 1. */
  from?: number
  to?: number
  /** The way a wall looks, by the plan's own north. */
  sides?: Side[]
  /** Corners of a shape without a hollow, in the drawing's metres. */
  area?: number[][]
}
interface Building {
  id: string
  name: string
  model: Venue
  /** Its first side gives the direction that a flat roof's sheets run. Without one, the rest of the model. */
  outline?: number[][]
  /** The material of whatever no part names. */
  faces: Partial<Record<SurfaceKind, string>>
  parts?: Part[]
}
export const { materials, buildings } = data as unknown as {
  materials: Record<string, Material>
  buildings: Building[]
}

const names = Object.keys(materials)
/** A material's row in `materialTable`, for a drawing that has its own shapes. Row 0 is for what stays plain: doors. */
export const materialRow = (name: string) => names.indexOf(name) + 1

/** For the shader: each material's pattern, its size and its strength, in order and after a plain row. */
export const tableOf = (list: Material[]) =>
  new Float32Array([
    0,
    1,
    1,
    0,
    ...list.flatMap(({ pattern, size, strength = 1 }) => {
      const own = materialPatterns[pattern]
      return [own.code, size?.[0] ?? own.size[0], size?.[1] ?? own.size[1], strength]
    }),
  ])
export const materialTable = tableOf(Object.values(materials))

// The drawing's colours, from `prepare-exterior.py`.
const frames = new Set([0x305465, 0x617e91, 0x526c79, 0x527f8d, 0x355968, 0xc3dcdf])
const panes = new Set([0x4e8794, 0x83b4bf, 0x9ccbd2, 0xb5d7de, 0x60959e, 0x89b6bb])
const rails = new Set([0x274654, 0x406576])
const treads = new Set([0x92abb8, 0xd2e0e3])
const rooms = new Set([0x8c9faa, 0xaac3ce, 0xa9c3ce])
const DECK = 0xd5dedf
/** A skylight's panes are this, a little lighter or darker by their slope. */
const SKYLIGHT = [0x8f, 0xb8, 0xc0]
/** Lower than this, an upright face is an edge. */
const EDGE = 0.6

function kindOf(colour: number, up: number, height: number, low: number): SurfaceKind {
  if (frames.has(colour)) return 'frame'
  if (panes.has(colour)) return up > 0.2 ? 'skylight' : 'glass'
  if (rails.has(colour)) return 'rail'
  if (treads.has(colour)) return 'stair'
  if (rooms.has(colour)) return 'inside'
  if (colour === bayColours.gate) return 'gate'
  if (colour === bayColours.cladding) return 'cladding'
  if (colour === bayColours.guard) return 'guard'
  if (up < 0.2) return height < EDGE ? 'edge' : 'wall'
  // The Sport Centre's courts.
  if (low < 0.1) return 'inside'
  const [r, g, b] = [colour >> 16, (colour >> 8) & 255, colour & 255].map((c, i) => c - SKYLIGHT[i])
  if (r === g && g === b && Math.abs(r) < 24) return 'skylight'
  return colour === DECK ? 'deck' : up > 0.985 ? 'roof' : 'slope'
}

type Point = [x: number, y: number, z: number]

/** Cuts a flat shape in two by a plane: `off` is the distance from it, and the first part is where that is not negative. */
function split(shape: Point[], off: (p: Point) => number): [Point[], Point[]] {
  const far = shape.map(off)
  if (far.every((d) => d >= -1e-4)) return [shape, []]
  if (far.every((d) => d <= 1e-4)) return [[], shape]
  const parts: [Point[], Point[]] = [[], []]
  shape.forEach((p, i) => {
    const j = (i + 1) % shape.length
    if (far[i] >= 0) parts[0].push(p)
    if (far[i] <= 0) parts[1].push(p)
    if (far[i] * far[j] >= 0) return
    const t = far[i] / (far[i] - far[j])
    const cross = p.map((v, k) => v + (shape[j][k] - v) * t) as Point
    parts[0].push(cross)
    parts[1].push(cross)
  })
  return parts
}

const turned = (ring: number[][]) =>
  Math.sign(
    ring.reduce((sum, [x, z], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * z, 0),
  )

/** The planes that bound a part, each positive inside it. */
function planes({ from, to, area }: Part): ((p: Point) => number)[] {
  const way = area ? turned(area) : 0
  return [
    ...(from === undefined ? [] : [([, y]: Point) => y - from]),
    ...(to === undefined ? [] : [([, y]: Point) => to - y]),
    ...(area ?? []).map(([ax, az], i) => {
      const [bx, bz] = area![(i + 1) % area!.length]
      const run = Math.hypot(bx - ax, bz - az)
      return ([x, , z]: Point) => (way * ((bx - ax) * (z - az) - (bz - az) * (x - ax))) / run
    }),
  ]
}

function holds(ring: number[][], x: number, z: number) {
  let odd = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, az], [bx, bz]] = [ring[i], ring[j]]
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd
  }
  return odd
}

const prepared = buildings.map((building) => {
  const ring = building.outline
  const [a, b] = ring ?? [
    [0, 0],
    [1, 0],
  ]
  const run = Math.hypot(b[0] - a[0], b[1] - a[1])
  return {
    ...building,
    /** The way its first side runs. */
    along: [(b[0] - a[0]) / run, (b[1] - a[1]) / run] as XY,
    middle: ring && ([0, 1].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / ring.length) as XY),
    faces: Object.fromEntries(Object.entries(building.faces).map(([kind, name]) => [kind, materialRow(name)])),
    parts: (building.parts ?? []).map((part) => ({ ...part, place: materialRow(part.material), planes: planes(part) })),
  }
})

export type DressedShell = Outline & {
  common: number
  solidEnd: number
  hidden?: number
  /** For each vertex: metres across and up the face for the pattern, then its place in `materialTable`. */
  surface: Float32Array
  /** For each vertex: how much light its face gets. */
  light: Float32Array
}
type Shell = Outline & { common: number; solidEnd: number; hidden?: number }

/** The exterior cut where one material meets another, in the drawing's own order. Its `indices` only count up. */
export function dressShell(shell: Shell, model: Venue): DressedShell {
  const { positions: p, colors, indices } = shell
  const own = prepared.filter((building) => building.model === model)
  const at: number[] = []
  const tints: number[] = []
  const surface: number[] = []
  const light: number[] = []
  const ends = [shell.common, shell.solidEnd, shell.hidden ?? 0]
  const moved = [0, 0, 0]
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k): Point => {
      const v = 3 * indices[i + k]
      return [p[v], p[v + 1], p[v + 2]]
    })
    const v = 3 * indices[i]
    const rgb = [colors[v], colors[v + 1], colors[v + 2]]
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const cross = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const size = Math.hypot(...cross) || 1
    const sign = cross[1] < 0 ? -1 : 1
    const [nx, ny, nz] = cross.map((q) => (sign * q) / size)
    const [x, z] = [(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3]
    const heights = [a[1], b[1], c[1]]
    const low = Math.min(...heights)
    const kind = kindOf((rgb[0] << 16) | (rgb[1] << 8) | rgb[2], ny, Math.max(...heights) - low, low)
    const building = own.find(({ outline }) => !outline || holds(outline, x, z))!
    const level = Math.hypot(nx, nz)
    // A wall's pattern runs along it. A slope's runs down it, and a flat roof's as its building does.
    let [tx, tz] = level > 0.05 ? [-nz / level, nx / level] : building.along
    if (tx < 0 || (tx === 0 && tz < 0)) [tx, tz] = [-tx, -tz]
    const place = ([px, py, pz]: Point): XY => [
      px * tx + pz * tz,
      ny < 0.2 ? py : level > 0.05 ? py / level : pz * tx - px * tz,
    ]
    // The surveyed roof of the Dining Hall's tower is a crumple of tiny faces, which would each have a shade.
    const lit =
      size < 0.1 && ny > 0.2 ? 0.98 : ny < 0.2 ? 0.93 + 0.05 * (nz * nz - nx * nx) : 0.92 + 0.08 * ny + 0.05 * (nz - nx)
    const put = (shape: Point[], material: number) => {
      for (let k = 1; k + 1 < shape.length; k++)
        for (const corner of [shape[0], shape[k], shape[k + 1]]) {
          at.push(...corner)
          tints.push(...rgb)
          surface.push(...place(corner), material)
          light.push(lit)
        }
    }
    const faces = (side: Side) => {
      // The drawing doesn't say which side of a wall is outside. The middle of its building does.
      const [mx, mz] = building.middle ?? [0, 0]
      const out = (x - mx) * nx + (z - mz) * nz < 0 ? -1 : 1
      const [ox, oz] = [nx * out, nz * out]
      return (Math.abs(ox) > Math.abs(oz) ? (ox > 0 ? 'east' : 'west') : oz > 0 ? 'south' : 'north') === side
    }
    let rest: Point[][] = [[a, b, c]]
    for (const part of building.parts) {
      if (!rest.length) break
      if (!part.on.includes(kind) || (part.sides && !part.sides.some(faces))) continue
      rest = rest.flatMap((shape) => {
        const outside: Point[][] = []
        let inside = shape
        for (const plane of part.planes) {
          const [near, far] = split(inside, plane)
          if (far.length > 2) outside.push(far)
          inside = near
          if (inside.length < 3) return [shape]
        }
        put(inside, part.place)
        return outside
      })
    }
    for (const shape of rest) put(shape, building.faces[kind] ?? 0)
    ends.forEach((end, k) => {
      if (i + 3 <= end) moved[k] = at.length / 3
    })
  }
  return {
    positions: new Float32Array(at),
    colors: new Uint8Array(tints),
    indices: Uint32Array.from({ length: at.length / 3 }, (_, i) => i),
    labels: [],
    common: moved[0],
    solidEnd: moved[1],
    ...(shell.hidden === undefined ? {} : { hidden: moved[2] }),
    surface: new Float32Array(surface),
    light: new Float32Array(light),
  }
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
/** A material's red, green and blue, 0 to 1, without any light on it. */
export const materialColour = (name: string, dark: boolean) => channels(materials[name][dark ? 'dark' : 'light'])

/**
 * Gives `shellVertices` of a dressed shell their materials' colours, and returns what the shader takes. `drop` is how
 * far the bases of the walls were lowered into the ground. The vertices after the shell's, its doors, stay plain.
 */
export function paintMaterials(
  vertices: Float32Array,
  { positions, surface, light }: DressedShell,
  dark: boolean,
  drop: number,
): SurfacePattern {
  const values = new Float32Array(vertices.length / 2)
  values.set(surface)
  const colours = names.map((name) => materialColour(name, dark))
  for (let i = 0; i < light.length; i++) {
    const colour = colours[surface[3 * i + 2] - 1]
    if (colour) for (let c = 0; c < 3; c++) vertices[6 * i + 3 + c] = Math.min(1, colour[c] * light[i])
    // The pattern keeps its size on the part of the wall that goes down into the ground.
    if (positions[3 * i + 1] === 0 && surface[3 * i + 1] === 0) values[3 * i + 1] = drop
  }
  return { values, table: materialTable, shader: patternShader }
}

/** `raised-walls.json` as a drawing: the strips of wall under the part of Floor 1 that stands higher. */
export function raisedOutline(walls: number[][]): Shell {
  const positions = walls.flatMap((wall) => {
    const [ax, az, bx, bz] = wall.map((mm) => mm / 1000)
    // A little into the slab over it, so no line of ground shows.
    const top = RAISED_FLOOR + 0.02
    return [ax, 0, az, bx, 0, bz, bx, top, bz, ax, 0, az, bx, top, bz, ax, top, az]
  })
  const count = positions.length / 3
  return {
    positions: new Float32Array(positions),
    colors: new Uint8Array(positions.length).fill(0x80),
    indices: Uint32Array.from({ length: count }, (_, i) => i),
    labels: [],
    common: count,
    solidEnd: count,
  }
}
