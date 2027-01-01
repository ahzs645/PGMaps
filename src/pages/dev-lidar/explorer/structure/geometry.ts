import type { SceneGeometry, PointSceneProps } from '@pgmaps/geo-toolkit/visualizations/react'
import { cross, difference, faceNormal, type Cylinder, type Mode, type Tree, type XYZ } from './model'

type Bounds = PointSceneProps['bounds']
type Primitives = SceneGeometry & { pickIndices: Int32Array }
export type Part = { tree: Tree; index: number }
export type Selection = { tree: Tree; index: number | null }
export const TINT = { normal: [110, 219, 209], active: [255, 190, 87], detail: [255, 97, 105] } as const

const unit = (p: XYZ): XYZ => {
  const d = Math.hypot(...p)
  return [p[0] / d, p[1] / d, p[2] / d]
}
export const centroid = (a: XYZ, b: XYZ, c?: XYZ): XYZ => [
  (a[0] + b[0] + (c?.[0] ?? 0)) / (c ? 3 : 2),
  (a[1] + b[1] + (c?.[1] ?? 0)) / (c ? 3 : 2),
  (a[2] + b[2] + (c?.[2] ?? 0)) / (c ? 3 : 2),
]
export function partCentre(selection: Part, mode: Mode): XYZ {
  const { tree, index } = selection
  if (mode === 'mesh') {
    const { faces, vertices } = tree.mesh!
    const [a, b, c] = faces[index]
    return centroid(vertices[a], vertices[b], vertices[c])
  }
  const c = tree.cylinders[index]
  return centroid(c.start, c.end)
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

function framing(rows: Tree[], mode: Mode) {
  const box: Bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  function include(p: XYZ, r = 0) {
    for (let k = 0; k < 3; k++) {
      box[k] = Math.min(box[k], p[k] - r)
      box[k + 3] = Math.max(box[k + 3], p[k] + r)
    }
  }
  for (const tree of rows) {
    if (mode === 'mesh') for (const v of tree.mesh!.vertices) include(v)
    else
      for (const c of tree.cylinders) {
        include(c.start, c.radius)
        include(c.end, c.radius)
      }
  }
  // Rebase before rounding to Float32. Large projected coordinates otherwise hide slender branches.
  const origin: XYZ = [(box[0] + box[3]) / 2, (box[1] + box[4]) / 2, box[2]]
  const span = Math.max(box[3] - box[0], box[4] - box[1], box[5] - box[2], 0.0001)
  const base = 10 ** Math.floor(Math.log10(span / 10))
  const step = base * [1, 2, 5, 10].find((n) => n * base >= span / 10)!
  const x = Math.max(step * 2, Math.ceil((box[3] - box[0]) / 2 / step) * step)
  const y = Math.max(step * 2, Math.ceil((box[4] - box[1]) / 2 / step) * step)
  const bounds: Bounds = [-x, -y, 0, x, y, box[5] - box[2]]
  return { origin, bounds, step }
}

// Fixed directional lighting preserves shape cues through rotations. Indexed meshes may be double sided.
const shade = (normal: XYZ, absolute = false) => {
  const dot = -0.46 * normal[0] - 0.58 * normal[1] + 0.67 * normal[2]
  return absolute ? 0.5 + 0.5 * Math.abs(dot) : 0.66 + 0.34 * dot
}

/** One pick ID per cylinder or mesh face. The optional point marker owns zero, the grid owns no ID. */
export function structureGeometry(rows: Tree[], mode: Mode, grid: boolean, selection: Selection | null) {
  if (!rows.length) return null
  const { origin, bounds, step } = framing(rows, mode)
  const count = rows.reduce((n, t) => n + (mode === 'mesh' ? t.mesh!.faces.length : t.cylinders.length), 0)
  const sides = count > 3000 ? 8 : 12
  const triangles = buffers(mode === 'mesh' ? count : mode === 'axes' ? 0 : count * 4 * sides, 3)
  const nx = Math.round(bounds[3] / step),
    ny = Math.round(bounds[4] / step)
  const lines = buffers((grid ? 2 * (nx + ny + 1) : 0) + (mode === 'axes' ? count : 0), 2)
  let line = 0,
    tri = 0
  if (grid) {
    const guide = (x: number, y: number, x2: number, y2: number) => {
      lines.positions.set([x, y, 0, x2, y2, 0], 6 * line)
      lines.colors.set([35, 60, 73, 35, 60, 73], 6 * line)
      lines.pickIndices[line++] = -1
    }
    for (let i = -nx; i <= nx; i++) guide(i * step, bounds[1], i * step, bounds[4])
    for (let i = -ny; i <= ny; i++) guide(bounds[0], i * step, bounds[3], i * step)
  }
  const parts: Part[] = []
  let tint: readonly number[] = TINT.normal
  const vertex = (data: Primitives, offset: number, p: XYZ, light: number) => {
    for (let k = 0; k < 3; k++) {
      data.positions[offset + k] = p[k] - origin[k]
      data.colors[offset + k] = Math.min(255, Math.round(tint[k] * light))
    }
  }
  const triangle = (a: XYZ, b: XYZ, c: XYZ, la: number, lb = la, lc = la) => {
    vertex(triangles, 9 * tri, a, la)
    vertex(triangles, 9 * tri + 3, b, lb)
    vertex(triangles, 9 * tri + 6, c, lc)
    triangles.pickIndices[tri++] = parts.length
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
          vertex(lines, line * 6, c.start, 1)
          vertex(lines, line * 6 + 3, c.end, 1)
          lines.pickIndices[line++] = parts.length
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
  const marker =
    selection && selection.index !== null
      ? difference(partCentre({ tree: selection.tree, index: selection.index }, mode), origin)
      : null
  return {
    bounds,
    triangles,
    lines,
    step,
    parts,
    positions: new Float32Array(marker ?? []),
    colors: new Uint8Array(marker ? TINT.detail : []),
  }
}
