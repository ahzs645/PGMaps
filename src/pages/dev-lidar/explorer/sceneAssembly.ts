import type { SceneGeometry } from '@pgmaps/geo-toolkit/visualizations/react'
import type { Coordinates } from './cloud'
import type { gridGeometry, LayerKind } from './sceneData'

export interface Cells {
  positions: Float32Array
  colors: Uint8Array
  indices: ArrayLike<number>
  voxelSize: number
  columnHeights?: Float32Array
}
type PointLayer = { positions: Float32Array; colors: Uint8Array; indices: Uint32Array }
type GridLayer = ReturnType<typeof gridGeometry>

export interface SceneLayer {
  kind: LayerKind
  /** First pick number of this layer. Its items follow in draw order. */
  start: number
  indices: Uint32Array
}

// Steps between neighbouring cells are darker than their tops, so the relief reads without a light source.
const STEP_SHADE = [0.62, 0.74, 0.62, 0.74]

/**
 * Columns as triangles, for a scene whose column slot is already taken. Each cell has a top, and a step
 * down to every lower neighbour. `skirt` closes the outer edge down to the base of the column.
 * `sheets` lists where each sheet starts when several share the buffers, so steps never cross from one to another.
 */
export function columnTriangles(cells: Cells, start: number, skirt: boolean, sheets = [0]): SceneGeometry {
  const { positions, colors, columnHeights, voxelSize: size } = cells
  const n = positions.length / 3
  const half = size / 2
  const key = (x: number, y: number) => Math.round(x / size - 0.25) * 1_000_003 + Math.round(y / size - 0.25)
  const tops = new Map<number, number>()
  const top = (i: number) => positions[3 * i + 2] + (columnHeights?.[i] ?? 0) / 2
  // Count the faces first. A large survey would otherwise grow several ordinary arrays by millions of values.
  const steps = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const
  const build = (write: null | { xyz: Float32Array; rgb: Uint8Array; picks: Int32Array }) => {
    let t = 0
    const face = (corners: number[], i: number, shade: number) => {
      if (write) {
        write.xyz.set(corners, t * 18)
        for (let v = 0; v < 6; v++)
          for (let c = 0; c < 3; c++) write.rgb[t * 18 + v * 3 + c] = colors[3 * i + c] * shade
        write.picks[2 * t] = write.picks[2 * t + 1] = start + i
      }
      t++
    }
    sheets.forEach((from, sheet) => {
      const to = sheets[sheet + 1] ?? n
      tops.clear()
      for (let i = from; i < to; i++) tops.set(key(positions[3 * i], positions[3 * i + 1]), top(i))
      for (let i = from; i < to; i++) {
        const x = positions[3 * i],
          y = positions[3 * i + 1],
          z = top(i)
        const l = x - half,
          r = x + half,
          b = y - half,
          f = y + half
        face([l, f, z, l, b, z, r, b, z, l, f, z, r, b, z, r, f, z], i, 1)
        steps.forEach(([dx, dy], side) => {
          const next = tops.get(key(x + dx * size, y + dy * size))
          const low = next ?? (skirt ? positions[3 * i + 2] - (columnHeights?.[i] ?? 0) / 2 : z)
          if (low >= z - 1e-4) return
          const [ax, ay, bx, by] = dx ? [x + dx * half, b, x + dx * half, f] : [l, y + dy * half, r, y + dy * half]
          face([ax, ay, z, ax, ay, low, bx, by, low, ax, ay, z, bx, by, low, bx, by, z], i, STEP_SHADE[side])
        })
      }
    })
    return t
  }
  const faces = build(null)
  const xyz = new Float32Array(faces * 18),
    rgb = new Uint8Array(faces * 18),
    picks = new Int32Array(faces * 2)
  build({ xyz, rgb, picks })
  return { positions: xyz, colors: rgb, pickIndices: picks }
}

/**
 * Fit every visible layer into one PointScene. It has one slot for points, cubes or columns, so cubes go there
 * first, then a lone surface, then points. Points join cubes as a depth-tested overlay. A surface with any other
 * layer becomes an open sheet, so the returns under a canopy stay visible from the side.
 */
export function assembleLayers(points: PointLayer | null, voxels: GridLayer | null, surface: GridLayer | null) {
  const layers: SceneLayer[] = []
  let start = 0
  const add = (kind: LayerKind, layer: PointLayer | GridLayer) => {
    layers.push({ kind, start, indices: layer.indices })
    start += layer.indices.length
  }
  const primary = voxels ?? (points ? null : surface) ?? points
  if (primary) add(primary === voxels ? 'voxels' : primary === surface ? 'surface' : 'points', primary)
  let overlay: SceneGeometry | undefined
  if (points && points !== primary) {
    const from = start
    overlay = {
      positions: points.positions,
      colors: points.colors,
      pickIndices: Int32Array.from(points.indices, (_, i) => from + i),
    }
    add('points', points)
  }
  let triangles: SceneGeometry | undefined
  if (surface && surface !== primary) {
    triangles = columnTriangles(surface, start, false)
    add('surface', surface)
  }
  return { primary, overlay, triangles, layers, count: start }
}
export type AssembledLayers = ReturnType<typeof assembleLayers>

/** Which layer and item a pick number belongs to. */
export function layerAt(layers: readonly SceneLayer[], index: number) {
  const layer = layers.find((l) => index >= l.start && index < l.start + l.indices.length)
  return layer ? { kind: layer.kind, item: layer.indices[index - layer.start] } : null
}

export function joinTriangles(...parts: (SceneGeometry | undefined)[]): SceneGeometry | undefined {
  const list = parts.filter((p): p is SceneGeometry => !!p && p.positions.length > 0)
  if (list.length < 2) return list[0]
  const size = list.reduce((n, p) => n + p.positions.length, 0)
  const positions = new Float32Array(size),
    colors = new Uint8Array(size),
    pickIndices = new Int32Array(size / 9).fill(-1)
  let at = 0
  for (const part of list) {
    positions.set(part.positions, at)
    colors.set(part.colors, at)
    if (part.pickIndices) pickIndices.set(part.pickIndices, at / 9)
    at += part.positions.length
  }
  return { positions, colors, pickIndices }
}

export function shiftBy(geometry: SceneGeometry, [dx, dy, dz]: Coordinates, firstPick = 0): SceneGeometry {
  const positions = Float32Array.from(geometry.positions)
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] += dx
    positions[i + 1] += dy
    positions[i + 2] += dz
  }
  return { ...geometry, positions, pickIndices: geometry.pickIndices?.map((i) => (i < 0 ? i : i + firstPick)) }
}

/** The scene highlights an item only in its first slot. Outline a pick in any other layer. */
export function pickOutline([x, y, z]: Coordinates, half: [number, number, number]): SceneGeometry {
  const [dx, dy, dz] = half
  const xyz: number[] = []
  const corner = (i: number) => [x + (i & 1 ? dx : -dx), y + (i & 2 ? dy : -dy), z + (i & 4 ? dz : -dz)]
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) xyz.push(...corner(i), ...corner(i | bit))
  const positions = new Float32Array(xyz)
  return { positions, colors: new Uint8Array(positions.length).fill(255) }
}

/** Guides, outlines and sheet edges share one line buffer. Only the segments of a layer with picks can be picked. */
export function joinLines(...parts: (SceneGeometry | undefined)[]): SceneGeometry {
  const list = parts.filter((p): p is SceneGeometry => !!p && p.positions.length > 0)
  if (list.length === 1) return list[0]
  const size = list.reduce((n, p) => n + p.positions.length, 0)
  const positions = new Float32Array(size),
    colors = new Uint8Array(size),
    pickIndices = list.some((p) => p.pickIndices) ? new Int32Array(size / 6).fill(-1) : undefined
  let at = 0
  for (const part of list) {
    positions.set(part.positions, at)
    colors.set(part.colors, at)
    if (part.pickIndices) pickIndices?.set(part.pickIndices, at / 6)
    at += part.positions.length
  }
  return pickIndices ? { positions, colors, pickIndices } : { positions, colors }
}

/** Move a layer's pick numbers into its own block. The vertices are shared with the original. */
export function numberFrom(geometry: SceneGeometry, firstPick: number): SceneGeometry {
  const { pickIndices } = geometry
  return pickIndices ? { ...geometry, pickIndices: pickIndices.map((i) => (i < 0 ? i : i + firstPick)) } : geometry
}

/** Returns and the points of other layers share one overlay buffer. */
export function joinPoints(...parts: (SceneGeometry | undefined)[]): SceneGeometry | undefined {
  const list = parts.filter((p): p is SceneGeometry => !!p && p.positions.length > 0)
  if (list.length < 2) return list[0]
  const size = list.reduce((n, p) => n + p.positions.length, 0)
  const positions = new Float32Array(size),
    colors = new Uint8Array(size),
    pickIndices = new Int32Array(size / 3).fill(-1)
  let at = 0
  for (const part of list) {
    positions.set(part.positions, at)
    colors.set(part.colors, at)
    if (part.pickIndices) pickIndices.set(part.pickIndices, at / 3)
    at += part.positions.length
  }
  return { positions, colors, pickIndices }
}

// Outward normal axis, sign and shade of each cube face, matching the cubes the scene draws itself.
const CUBE_FACES = [
  [0, 1, 0.83],
  [0, -1, 0.83],
  [1, 1, 0.68],
  [1, -1, 0.68],
  [2, 1, 1],
  [2, -1, 1],
] as const

/**
 * Cubes as triangles, for layers drawn while the scene's one cube slot is taken. Faces between two cubes are left
 * out. Centres sit on one grid of `size`. `scale` draws each cube smaller about its centre, and then keeps every face.
 * Triangle picks count the cubes from 0.
 */
export function cubeTriangles(centres: Float32Array, colors: Uint8Array, size: number, scale = 1): SceneGeometry {
  const n = centres.length / 3
  const cell = new Int32Array(centres.length)
  const low = [0, 0, 0],
    high = [0, 0, 0]
  for (let i = 0; i < centres.length; i++) {
    const k = i % 3
    cell[i] = Math.round((centres[i] - centres[k]) / size)
    low[k] = Math.min(low[k], cell[i])
    high[k] = Math.max(high[k], cell[i])
  }
  // One empty cell on every side, so a neighbour outside the grid has a number of its own.
  const wide = high[0] - low[0] + 3,
    deep = high[1] - low[1] + 3
  const key = (x: number, y: number, z: number) => x - low[0] + 1 + wide * (y - low[1] + 1 + deep * (z - low[2] + 1))
  const filled = new Set<number>()
  if (scale === 1) for (let i = 0; i < n; i++) filled.add(key(cell[3 * i], cell[3 * i + 1], cell[3 * i + 2]))
  const open = (i: number, axis: number, sign: number) => {
    if (scale !== 1) return true
    const at = [cell[3 * i], cell[3 * i + 1], cell[3 * i + 2]]
    at[axis] += sign
    return !filled.has(key(at[0], at[1], at[2]))
  }
  const faces: number[] = []
  for (let i = 0; i < n; i++)
    CUBE_FACES.forEach(([axis, sign], face) => {
      if (open(i, axis, sign)) faces.push(i * 6 + face)
    })
  const positions = new Float32Array(faces.length * 18),
    rgb = new Uint8Array(faces.length * 18),
    pickIndices = new Int32Array(faces.length * 2)
  const half = (size * scale) / 2
  faces.forEach((code, f) => {
    const i = Math.floor(code / 6)
    const [axis, sign, shade] = CUBE_FACES[code % 6]
    const u = (axis + 1) % 3,
      v = (axis + 2) % 3
    ;[
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ].forEach(([a, b], corner) => {
      const at = f * 18 + corner * 3
      positions[at + axis] = centres[3 * i + axis] + sign * half
      positions[at + u] = centres[3 * i + u] + a * half
      positions[at + v] = centres[3 * i + v] + b * half
      for (let k = 0; k < 3; k++) rgb[at + k] = colors[3 * i + k] * shade
    })
    pickIndices[2 * f] = pickIndices[2 * f + 1] = i
  })
  return { positions, colors: rgb, pickIndices }
}
