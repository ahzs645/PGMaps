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
import { RAISED_FLOOR, type Venue } from './mapFloors'
import type { OwnFaces } from './outside'
import type { WallPieces } from './shellFaces'
import { holds, kindOf, split, turned, type Point, type SurfaceKind } from './shellSurfaces'
import { materialPatterns, patternShader, type MaterialPattern } from './materialPatterns'

type XY = [number, number]
export type { SurfaceKind } from './shellSurfaces'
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
/** A material's row in `materialTable`, for a drawing that has its own shapes. Row 0 is for what stays plain. */
export const materialRow = (name: string) => names.indexOf(name) + 1
/** What the corner of a dressed shell is made of. Empty for what stays plain. */
export const materialAt = ({ surface }: Pick<DressedShell, 'surface'>, corner: number) =>
  names[surface[3 * corner + 2] - 1] ?? ''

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

const prepared = buildings.map((building) => {
  const ring = building.outline
  const [a, b] = ring ?? [
    [0, 0],
    [1, 0],
  ]
  const run = Math.hypot(b[0] - a[0], b[1] - a[1])
  return {
    ...building,
    roof: building.faces.roof!,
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
  rooted?: number
  rooms?: number
  /** For each vertex: metres across and up the face for the pattern, then its place in `materialTable`. */
  surface: Float32Array
  /** For each vertex: how much light its face gets. */
  light: Float32Array
}
type Shell = Outline & {
  common: number
  solidEnd: number
  hidden?: number
  rooted?: number
  rooms?: number
  own?: OwnFaces
  walls?: WallPieces
}

/** How much light a face gets, by the way it looks. */
const lightOf = (nx: number, ny: number, nz: number) =>
  ny < 0.2 ? 0.93 + 0.05 * (nz * nz - nx * nx) : 0.92 + 0.08 * ny + 0.05 * (nz - nx)

/** The exterior cut where one material meets another, in the drawing's own order. Its `indices` only count up. */
export function dressShell(shell: Shell, model: Venue): DressedShell {
  const { positions: p, colors, indices } = shell
  const own = prepared.filter((building) => building.model === model)
  const at: number[] = []
  const tints: number[] = []
  const surface: number[] = []
  const light: number[] = []
  const ends = [shell.common, shell.solidEnd, shell.hidden ?? 0, shell.rooted ?? 0, shell.rooms ?? 0]
  const moved = [0, 0, 0, 0, 0]
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k): Point => {
      const v = 3 * indices[i + k]
      return [p[v], p[v + 1], p[v + 2]]
    })
    const v = 3 * indices[i]
    const rgb = [colors[v], colors[v + 1], colors[v + 2]]
    // What `outside.ts` added says itself what it is made of.
    const mine = shell.own && indices[i] - shell.own.first
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const cross = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const size = Math.hypot(...cross) || 1
    const sign = cross[1] < 0 ? -1 : 1
    const [nx, ny, nz] = cross.map((q) => (sign * q) / size)
    const close = () =>
      ends.forEach((end, k) => {
        if (i + 3 <= end) moved[k] = at.length / 3
      })
    if (mine !== undefined && mine >= 0) {
      const material = materialRow(shell.own!.materials[mine])
      ;[a, b, c].forEach((corner, k) => {
        const from = 2 * (indices[i + k] - shell.own!.first)
        at.push(...corner)
        tints.push(...rgb)
        surface.push(shell.own!.places[from], shell.own!.places[from + 1], material)
        light.push(lightOf(nx, ny, nz))
      })
      close()
      continue
    }
    const wall = shell.walls?.get(indices[i])
    // The two halves of a wall are of one building, and so are its pieces. Cut at different heights, a gap opened
    // between them, and the edge of two buildings ran up the wall in teeth.
    const [x, z] =
      wall ??
      [0, 2].map((k) =>
        ny < 0.2 ? (Math.min(a[k], b[k], c[k]) + Math.max(a[k], b[k], c[k])) / 2 : (a[k] + b[k] + c[k]) / 3,
      )
    const heights = [a[1], b[1], c[1]]
    const low = Math.min(...heights)
    const height = wall?.[2] ?? Math.max(...heights) - low
    const kind = kindOf((rgb[0] << 16) | (rgb[1] << 8) | rgb[2], wall ? 0 : ny, height, low)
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
    const lit = size < 0.1 && ny > 0.2 ? 0.98 : lightOf(nx, ny, nz)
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
    close()
  }
  return {
    positions: new Float32Array(at),
    colors: new Uint8Array(tints),
    indices: Uint32Array.from({ length: at.length / 3 }, (_, i) => i),
    labels: [],
    common: moved[0],
    solidEnd: moved[1],
    ...(shell.hidden === undefined ? {} : { hidden: moved[2] }),
    ...(shell.rooted === undefined ? {} : { rooted: moved[3] }),
    ...(shell.rooms === undefined ? {} : { rooms: moved[4] }),
    surface: new Float32Array(surface),
    light: new Float32Array(light),
  }
}

/** What the flat roof over a point of the main campus is made of, from its middle in the drawing's metres. */
export const roofMaterial = (x: number, z: number): Material =>
  materials[prepared.find(({ model, outline }) => model === 'main' && (!outline || holds(outline, x, z)))!.roof]

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
/** A material's red, green and blue, 0 to 1, without any light on it. */
export const materialColour = (name: string, dark: boolean) => channels(materials[name][dark ? 'dark' : 'light'])

/**
 * Gives `shellVertices` of a dressed shell their materials' colours, and returns what the shader takes. `drop` is how
 * far the bases of the walls were lowered into the ground.
 */
export function paintMaterials(
  vertices: Float32Array,
  { positions, surface, light }: DressedShell,
  dark: boolean,
  drop: number,
): SurfacePattern {
  const values = surface.slice()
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
