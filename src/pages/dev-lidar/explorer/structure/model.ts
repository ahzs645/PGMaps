/** A portable local model uses metric, right-handed XYZ, with Z pointing up. */
export type XYZ = [number, number, number]
export interface Cylinder {
  id: string
  parent: string | null
  start: XYZ
  end: XYZ
  radius: number
}
export interface Mesh {
  vertices: XYZ[]
  faces: XYZ[]
}

const supplied = {
  dbhCm: 'DBH (cm)',
  crownRadius: 'Crown radius (m)',
  dimension: 'Dimension',
  monocotal: 'Monocotal',
  bend: 'Bend',
  branchSlope: 'Branch slope',
  dominance: 'Dominance',
  branchAngle: 'Branch angle (°)',
  children: 'Children',
}
export const fields = {
  height: 'Height (m)',
  volume: 'QSM (m³)',
  cylinders: 'Cylinders',
  ...supplied,
  diameter: 'Max diameter (cm)',
  length: 'Axis length (m)',
  baseX: 'Base X (m)',
  baseY: 'Base Y (m)',
  baseZ: 'Base Z (m)',
  faces: 'Triangles',
  area: 'Mesh area (m²)',
}
export type Field = keyof typeof fields
export type Tree = {
  id: string
  cylinders: Cylinder[]
  mesh?: Mesh
  values: Record<Field, number | null>
}
export interface Structure {
  source: string
  synthetic: boolean
  trees: Tree[]
}
export const FORMAT = 'pgmaps-tree-structure-v1'
export const MAX_BYTES = 8 * 1024 * 1024
export type Mode = 'cylinders' | 'axes' | 'mesh'
export const supports = (tree: Tree, mode: Mode) => (mode === 'mesh' ? !!tree.mesh : tree.cylinders.length > 0)

export const difference = (a: XYZ, b: XYZ): XYZ => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const cross = (a: XYZ, b: XYZ): XYZ => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
export const axisLength = (c: Cylinder) => Math.hypot(...difference(c.end, c.start))
export const volume = (c: Cylinder) => Math.PI * c.radius * c.radius * axisLength(c)
export const faceNormal = (mesh: Mesh, [a, b, c]: XYZ) =>
  cross(difference(mesh.vertices[b], mesh.vertices[a]), difference(mesh.vertices[c], mesh.vertices[a]))
export const faceArea = (mesh: Mesh, face: XYZ) => Math.hypot(...faceNormal(mesh, face)) / 2

function record(value: unknown, where: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(where + ' must be an object.')
  return value as Record<string, unknown>
}
function name(value: unknown, where: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > 128)
    throw Error(where + ' needs 1 to 128 characters.')
  return value.trim()
}
function id(value: unknown, where: string) {
  return Number.isSafeInteger(value) ? String(value) : name(value, where)
}
function number(value: unknown, where: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e8)
    throw Error(where + ' must be finite and within ±100,000,000.')
  return value
}
function xyz(value: unknown, where: string): XYZ {
  if (!Array.isArray(value) || value.length !== 3) throw Error(where + ' needs three numbers.')
  return [number(value[0], where), number(value[1], where), number(value[2], where)]
}

function cylinderSet(raw: unknown[], label: string) {
  const ids = new Map<string, Cylinder>()
  const cylinders = raw.map((item, index) => {
    const at = label + ' cylinder ' + (index + 1)
    const c = record(item, at)
    const cylinder: Cylinder = {
      id: id(c.id, at + ' ID'),
      parent: c.parent === null ? null : id(c.parent, at + ' parent'),
      radius: number(c.radius, at + ' radius'),
      start: xyz(c.start, at + ' start'),
      end: xyz(c.end, at + ' end'),
    }
    if (ids.has(cylinder.id)) throw Error(at + ' has a duplicate ID.')
    if (cylinder.radius <= 0 || axisLength(cylinder) === 0) throw Error(at + ' needs a positive radius and length.')
    ids.set(cylinder.id, cylinder)
    return cylinder
  })
  if (cylinders.length && cylinders.filter((c) => c.parent === null).length !== 1)
    throw Error(label + ' needs exactly one root cylinder with a null parent.')
  // Accept out-of-order parents. Mark completed paths once, without recursing through long stems.
  const done = new Set<string>()
  for (const c of cylinders) {
    const path = new Set<string>()
    let p = c
    while (!done.has(p.id)) {
      if (path.has(p.id)) throw Error(label + ' contains a parent cycle.')
      path.add(p.id)
      if (p.parent === null) break
      const parent = ids.get(p.parent)
      if (!parent) throw Error(label + ' references an unknown parent ' + p.parent + '.')
      p = parent
    }
    for (const key of path) done.add(key)
  }
  return cylinders
}

function readMetrics(raw: unknown) {
  const extras = raw === undefined ? {} : record(raw, 'Tree metrics')
  const entries = Object.keys(supplied).map((key) => {
    const value = extras[key]
    if (value == null) return [key, null]
    const v = number(value, key)
    if (
      (key === 'dbhCm' && v <= 0) ||
      (key === 'crownRadius' && v < 0) ||
      (key === 'branchAngle' && (v < 0 || v > 180))
    )
      throw Error('Invalid ' + key + ' value.')
    return [key, v]
  })
  return Object.fromEntries(entries) as Record<keyof typeof supplied, number | null>
}

/** Validate the entire document before replacing a visible model. */
export function parseStructure(raw: unknown): Structure {
  const data = record(raw, 'JSON file')
  if (data.format !== FORMAT || data.units !== 'm')
    throw Error('Expected ' + FORMAT + ' with units "m". Download the example for the file layout.')
  if (data.synthetic !== undefined && typeof data.synthetic !== 'boolean')
    throw Error('Synthetic must be true or false.')
  const source = name(data.source, 'Source')
  if (!Array.isArray(data.trees) || !data.trees.length || data.trees.length > 1000)
    throw Error('Supply 1 to 1,000 trees.')
  const seen = new Set<string>()
  let branches = 0,
    vertices = 0,
    faces = 0
  const trees = data.trees.map((item, i): Tree => {
    const tree = record(item, 'Tree ' + (i + 1))
    const key = id(tree.id, 'Tree ' + (i + 1) + ' ID')
    const label = 'Tree ' + key
    if (seen.has(key)) throw Error('Duplicate tree ID ' + key + '.')
    seen.add(key)
    const items = tree.cylinders === undefined ? [] : tree.cylinders
    if (!Array.isArray(items)) throw Error(label + ' cylinders must be an array.')
    branches += items.length
    if (branches > 12000) throw Error('The file exceeds 12,000 cylinders.')
    const cylinders = cylinderSet(items, label)
    let mesh: Mesh | undefined
    let area = 0
    if (tree.mesh !== undefined) {
      const m = record(tree.mesh, label + ' mesh')
      if (!Array.isArray(m.vertices) || !m.vertices.length || !Array.isArray(m.faces) || !m.faces.length)
        throw Error(label + ' needs mesh vertices and triangle faces.')
      vertices += m.vertices.length
      faces += m.faces.length
      if (vertices > 100000 || faces > 100000) throw Error('The file exceeds 100,000 vertices or 100,000 faces.')
      const shape: Mesh = { vertices: m.vertices.map((v) => xyz(v, label + ' mesh vertex')), faces: [] }
      const used = new Set<number>()
      for (const value of m.faces) {
        const face = xyz(value, label + ' face')
        if (face.some((k) => !Number.isInteger(k) || k < 0 || k >= shape.vertices.length))
          throw Error(label + ' has an invalid mesh index. Use zero-based indices.')
        const size = faceArea(shape, face)
        if (!size) throw Error(label + ' has a degenerate triangle.')
        for (const n of face) used.add(n)
        shape.faces.push(face)
        area += size
      }
      if (used.size !== shape.vertices.length) throw Error(label + ' has unreferenced mesh vertices.')
      mesh = shape
    }
    if (!cylinders.length && !mesh) throw Error(label + ' needs cylinders or an indexed mesh.')
    const base = cylinders.find((c) => c.parent === null)?.start
    let minZ = Infinity,
      maxZ = -Infinity,
      length = 0,
      total = 0,
      diameter = 0
    for (const c of cylinders) {
      minZ = Math.min(minZ, c.start[2], c.end[2])
      maxZ = Math.max(maxZ, c.start[2], c.end[2])
      length += axisLength(c)
      total += volume(c)
      diameter = Math.max(diameter, 200 * c.radius)
    }
    if (!cylinders.length && mesh)
      for (const p of mesh.vertices) {
        minZ = Math.min(minZ, p[2])
        maxZ = Math.max(maxZ, p[2])
      }
    return {
      id: key,
      cylinders,
      mesh,
      values: {
        ...readMetrics(tree.metrics),
        height: maxZ - minZ,
        volume: base ? total : null,
        cylinders: cylinders.length,
        length: base ? length : null,
        diameter: base ? diameter : null,
        baseX: base?.[0] ?? null,
        baseY: base?.[1] ?? null,
        baseZ: base?.[2] ?? null,
        faces: mesh?.faces.length ?? 0,
        area: mesh ? area : null,
      },
    }
  })
  return { source, synthetic: data.synthetic === true, trees }
}

export type Ranges = Partial<Record<Field, [number | null, number | null]>>
export function matches(tree: Tree, ranges: Ranges) {
  return (Object.keys(ranges) as Field[]).every((key) => {
    const [lo, hi] = ranges[key]!
    const n = tree.values[key]
    return n !== null && (lo === null || n >= lo) && (hi === null || n <= hi)
  })
}
export type Sort = { field: Field | 'id'; descending: boolean }
const collator = new Intl.Collator('en', { numeric: true })
export function orderTrees(rows: Tree[], sort: Sort) {
  const field = sort.field
  return [...rows].sort((a, b) => {
    const tie = collator.compare(a.id, b.id)
    const sign = sort.descending ? -1 : 1
    if (field === 'id') return tie * sign
    const av = a.values[field],
      bv = b.values[field]
    if (av === null || bv === null) return av === bv ? tie : av === null ? 1 : -1
    return (av - bv) * sign || tie
  })
}
