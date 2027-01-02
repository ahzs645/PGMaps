import type { SceneGeometry } from '@pgmaps/geo-toolkit/visualizations/react'
import { joinLines, pickOutline } from '../sceneAssembly'
import type { Bounds } from '../sceneData'
import { cross, difference, faceNormal, type Cylinder, type Mode, type Tree, type XYZ } from './model'

type Primitives = SceneGeometry & { pickIndices: Int32Array }
export type Part = { tree: Tree; index: number }
export type Selection = { tree: Tree; index: number | null }
export const TINT = { normal: [110, 219, 209], active: [255, 190, 87], detail: [255, 97, 105] } as const
export const SWATCH = '#6edbd1'

const unit = (p: XYZ): XYZ => {
  const d = Math.hypot(...p)
  return [p[0] / d, p[1] / d, p[2] / d]
}
/** Form rings in the plane perpendicular to the measured axis, including vertical stems. */
export function rings(c: Cylinder, sides: number, endRadius = c.radius) {
  const axis = unit(difference(c.end, c.start))
  const u = unit(cross(axis, Math.abs(axis[2]) < 0.85 ? [0, 0, 1] : [0, 1, 0]))
  const v = cross(axis, u)
  const radial = Array.from({ length: sides }, (_, i): XYZ => {
    const a = (i * 2 * Math.PI) / sides
    const x = Math.cos(a),
      y = Math.sin(a)
    return [x * u[0] + y * v[0], x * u[1] + y * v[1], x * u[2] + y * v[2]]
  })
  const ring = (p: XYZ, r: number) => radial.map((d): XYZ => [p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r])
  return { axis, radial, start: ring(c.start, c.radius), end: ring(c.end, endRadius) }
}
function buffers(n: number, vertices: number): Primitives {
  const size = n * vertices * 3
  return { positions: new Float32Array(size), colors: new Uint8Array(size), pickIndices: new Int32Array(n) }
}

const emptyBox = (): Bounds => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
function include(box: Bounds, p: XYZ, r = 0) {
  for (let k = 0; k < 3; k++) {
    box[k] = Math.min(box[k], p[k] - r)
    box[k + 3] = Math.max(box[k + 3], p[k] + r)
  }
}

/** Every cylinder and mesh vertex in file coordinates, so the placement is the same in every mode. */
export function treeBox(trees: readonly Tree[]): Bounds {
  const box = emptyBox()
  for (const tree of trees) {
    for (const v of tree.mesh?.vertices ?? []) include(box, v)
    for (const c of tree.cylinders) {
      include(box, c.start, c.radius)
      include(box, c.end, c.radius)
    }
  }
  return box
}

// Fixed directional lighting preserves shape cues through rotations. Indexed meshes may be double sided.
const shade = (normal: XYZ, absolute = false) => {
  const dot = -0.46 * normal[0] - 0.58 * normal[1] + 0.67 * normal[2]
  return absolute ? 0.5 + 0.5 * Math.abs(dot) : 0.66 + 0.34 * dot
}

/** A box round the picked part, so it can be found among the returns. Slender parts get a box of 30 cm. */
function outline({ tree, index }: Part, mode: Mode, shift: XYZ) {
  const box = emptyBox()
  if (mode === 'mesh') for (const v of tree.mesh!.faces[index]) include(box, tree.mesh!.vertices[v])
  else {
    const c = tree.cylinders[index]
    include(box, c.start, c.radius)
    include(box, c.end, c.radius)
  }
  const centre = (k: number) => (box[k] + box[k + 3]) / 2 + shift[k]
  const half = (k: number) => Math.max(0.15, (box[k + 3] - box[k]) / 2 + 0.03)
  return pickOutline([centre(0), centre(1), centre(2)], [half(0), half(1), half(2)])
}

/** One pick number per cylinder or mesh face, in the order of `parts`. `shift` moves file coordinates onto the plot. */
export function structureGeometry(rows: readonly Tree[], mode: Mode, shift: XYZ, selection: Selection | null) {
  const count = rows.reduce((n, t) => n + (mode === 'mesh' ? t.mesh!.faces.length : t.cylinders.length), 0)
  if (!count) return null
  const sides = count > 3000 ? 8 : 12
  const triangles = buffers(mode === 'mesh' ? count : mode === 'axes' ? 0 : count * 4 * sides, 3)
  const axes = buffers(mode === 'axes' ? count : 0, 2)
  let line = 0,
    tri = 0
  const parts: Part[] = []
  let tint: readonly number[] = TINT.normal
  // Shift before rounding to Float32. Large projected coordinates otherwise hide slender branches.
  const vertex = (data: Primitives, offset: number, p: XYZ, light: number) => {
    for (let k = 0; k < 3; k++) {
      data.positions[offset + k] = p[k] + shift[k]
      data.colors[offset + k] = Math.min(255, Math.round(tint[k] * light))
    }
  }
  const triangle = (a: XYZ, b: XYZ, c: XYZ, la: number, lb = la, lc = la) => {
    vertex(triangles, 9 * tri, a, la)
    vertex(triangles, 9 * tri + 3, b, lb)
    vertex(triangles, 9 * tri + 6, c, lc)
    triangles.pickIndices[tri++] = parts.length - 1
  }
  for (const tree of rows) {
    const partsInTree = mode === 'mesh' ? tree.mesh!.faces.length : tree.cylinders.length
    for (let index = 0; index < partsInTree; index++) {
      parts.push({ tree, index })
      tint = selection?.tree !== tree ? TINT.normal : selection.index === index ? TINT.detail : TINT.active
      if (mode === 'mesh') {
        const mesh = tree.mesh!
        const face = mesh.faces[index]
        const [a, b, c] = face
        triangle(mesh.vertices[a], mesh.vertices[b], mesh.vertices[c], shade(unit(faceNormal(mesh, face)), true))
      } else {
        const c = tree.cylinders[index]
        if (mode === 'axes') {
          vertex(axes, line * 6, c.start, 1)
          vertex(axes, line * 6 + 3, c.end, 1)
          axes.pickIndices[line++] = parts.length - 1
        } else {
          const { start, end, axis, radial } = rings(c, sides)
          const lights = radial.map((n) => shade(n))
          const cap = shade(axis)
          for (let i = 0; i < sides; i++) {
            const j = (i + 1) % sides
            triangle(start[i], start[j], end[i], lights[i], lights[j], lights[i])
            triangle(end[i], start[j], end[j], lights[i], lights[j], lights[j])
            triangle(c.start, start[j], start[i], 1.32 - cap)
            triangle(c.end, end[i], end[j], cap)
          }
        }
      }
    }
  }
  const marked = selection && selection.index !== null && rows.includes(selection.tree)
  const box = marked ? outline({ tree: selection.tree, index: selection.index! }, mode, shift) : undefined
  return {
    parts,
    triangles: mode === 'axes' ? undefined : triangles,
    lines: mode === 'axes' || box ? joinLines(axes, box) : undefined,
  }
}
