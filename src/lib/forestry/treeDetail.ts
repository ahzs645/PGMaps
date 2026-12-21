import { fetchJson } from '@/lib/fetchJson'
import { catalog } from './forestSimulation'
import type { TreeInstance } from './treeModel'

export type TreeForm = string
export type TreeMesh = { vertices: Uint8Array; indices: Uint16Array }
export type TreeLibrary = { models: Record<TreeForm, TreeMesh[]>; needle: Uint8Array; broad: Uint8Array }
type Packed = {
  version: number
  revision: string
  models: Record<TreeForm, { vertices: string; indices: string }[]>
  needle: string
  broad: string
}
function decode(text: string) {
  const s = atob(text),
    a = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i)
  return a
}

/** Read the interleaved vertex format written by scripts/trees/build.mjs. */
export function decodeTreeLibrary(data: Packed): TreeLibrary {
  const models = {} as TreeLibrary['models']
  const needle = decode(data.needle),
    broad = decode(data.broad)
  if (
    data.version !== 2 ||
    data.revision !== catalog.revision ||
    needle.length !== 128 ** 2 ||
    broad.length !== 128 ** 2
  )
    throw Error('Unexpected tree atlas')
  for (const form of [...catalog.entries.map((entry) => entry.key), 'snag']) {
    const levels = data.models[form]
    if (levels?.length !== 3) throw Error('Missing tree detail level')
    models[form] = levels.map((p) => {
      const vertices = decode(p.vertices),
        indices = new Uint16Array(decode(p.indices).buffer)
      if (
        !vertices.length ||
        vertices.length % 16 ||
        !indices.length ||
        indices.length % 3 ||
        indices.some((i) => i >= vertices.length / 16)
      )
        throw Error('Malformed tree geometry')
      return { vertices, indices }
    })
  }
  return { models, needle, broad }
}

let library: Promise<TreeLibrary> | undefined
export function loadTreeLibrary() {
  return (library ??= fetchJson<Packed>(new URL('./trees.generated.json.gz', import.meta.url).href)
    .then(decodeTreeLibrary)
    .catch((err) => {
      library = undefined
      throw err
    }))
}

// The camera is the intersection of the clip-space x=0, y=0 and w=0 planes.
// The z row can be remapped for depth. All coordinates are relative to the layer origin.
export function projectionEye(m: ArrayLike<number>): [number, number, number] | null {
  const a = m[0],
    b = m[4],
    c = m[8],
    d = m[1],
    e = m[5],
    f = m[9],
    g = m[3],
    h = m[7],
    i = m[11]
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  if (!det) return null
  const x = -m[12],
    y = -m[13],
    z = -m[15]
  return [
    ((e * i - f * h) * x + (c * h - b * i) * y + (b * f - c * e) * z) / det,
    ((f * g - d * i) * x + (a * i - c * g) * y + (c * d - a * f) * z) / det,
    ((d * h - e * g) * x + (b * g - a * h) * y + (a * e - b * d) * z) / det,
  ]
}

export function detailLevel(distance: number) {
  return distance < 55 ? 0 : distance < 120 ? 1 : distance < 190 ? 2 : -1
}

export function meshCoverage(distance: number) {
  const t = Math.max(0, Math.min(1, (190 - distance) / 20))
  return t * t * (3 - 2 * t)
}

export type DetailSource = 'inventory' | 'conifer' | 'bare'
export function treeForm(tree: TreeInstance, source: DetailSource): TreeForm {
  if (source === 'bare') return 'snag'
  if (tree.drawing) return tree.drawing
  // Unclassified LiDAR crowns get deterministic visual variation only.
  if (source === 'conifer') return (['pine', 'spruce', 'fir'] as const)[tree.variant % 3]
  return tree.species
}

// A conservative bound about the stem centre. Reject only if the whole tree is outside a clip plane.
export function inView(m: ArrayLike<number>, x: number, y: number, z: number, r: number) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15]
  for (let row = 0; row < 2; row++) {
    const p = m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row]
    if (Math.abs(p) > w + r) return false
  }
  return true
}
