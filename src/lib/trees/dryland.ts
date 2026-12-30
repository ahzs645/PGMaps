/**
 * Regional, illustrative scenery for dry trips. The set is separate from
 * inventory species and the calibrated 29-drawing bank. Lengths in metres.
 */
import { fromBase64 } from '../bytes'
import catalog from '../forestry/treegen.json'

export const drylandNames = {
  sage: 'Big Sagebrush',
  rabbitbrush: 'Rubber Rabbitbrush',
  bitterbrush: 'Antelope Bitterbrush',
  creosote: 'Creosote Bush',
  brittle: 'Brittlebush',
  plume: 'Apache Plume',
  saltbush: 'Spiny Saltbush',
  mahogany: 'Mountain Mahogany',
  beavertail: 'Beavertail Cactus',
  agave: 'Century Plant',
  rice: 'Indian Ricegrass',
  grama: 'Blue Grama',
  feather: 'Mexican Feather Grass',
  fiveSpot: 'Desert Five-spot',
  marigold: 'Desert Marigold',
  juniper: 'Rocky Mountain Juniper',
  pinyon: 'Two-needle Pinyon',
  pine: 'Ponderosa Pine',
  cottonwood: 'Fremont Cottonwood',
  joshua: 'Joshua Tree',
  mesquite: 'Velvet Mesquite',
  palm: 'California Fan Palm',
  granite: 'Granite Boulder',
  sandstone: 'Red Sandstone',
  ironstone: 'Desert Ironstone',
  scoria: 'Volcanic Scoria',
  pebbles: 'River Basalt',
  scree: 'Alpine Scree',
  cliff: 'Sandstone Cliff Face',
  slate: 'Slate Slab',
  limestone: 'Limestone Outcrop',
  stump: 'Splintered Stump',
  log: 'Hollow Log',
  twigs: 'Scattered Twigs',
  cones: 'Pinecone Cluster',
} as const
export type DrylandKey = keyof typeof drylandNames
export const drylandKeys = Object.keys(drylandNames) as DrylandKey[]
export function drylandKey(value: string | null): DrylandKey | undefined {
  return drylandKeys.find((k) => value === k || value === drylandNames[k])
}
/** Stable recipe variants. Adjacent members of the same patch use different seeds. */
export function variantCount(key: DrylandKey) {
  if (['sage', 'creosote', 'rabbitbrush', 'saltbush'].includes(key)) return 4
  if (['bitterbrush', 'brittle', 'plume', 'granite', 'sandstone', 'scoria', 'ironstone'].includes(key)) return 3
  if (
    [
      'pine',
      'pinyon',
      'juniper',
      'cottonwood',
      'joshua',
      'mesquite',
      'mahogany',
      'beavertail',
      'stump',
      'log',
      'cliff',
    ].includes(key)
  )
    return 2
  return 1
}

export type DrylandShape = {
  positions: Float32Array
  normals: Float32Array
  colors: Float32Array
  indices: Uint16Array
  leaf: Uint8Array
  uv?: Float32Array
}
export type DrylandVariant = {
  seed: number
  detail: DrylandShape
  simple: DrylandShape
  solid: DrylandShape
  cutout?: Uint8Array
}
type Description = { id: number; name: string; kind: string; botanicalName: string; height: number; width: number }
export type DrylandModel = Description & DrylandVariant & { variants: DrylandVariant[] }
export type DrylandBank = Record<DrylandKey, DrylandModel>
type Packed = { p: string; n: string; c: string; i: string; bark: number; uv?: string }
type Recipe = { seed: number; detail: Packed; simple: Packed; solid?: Packed; cutout?: string }
type Model = Description & { variants: Recipe[] }
export type PackedBank = { version: number; revision: string; models: Record<DrylandKey, Model> }
export const sheetSize = 128

function unpack(mesh: Packed, unit: number): DrylandShape {
  const xyz = new Int16Array(fromBase64(mesh.p).buffer)
  const rgb = fromBase64(mesh.c)
  const n = new Int8Array(fromBase64(mesh.n).buffer)
  const indices = new Uint16Array(fromBase64(mesh.i).buffer)
  const vertices = xyz.length / 3
  const coords = mesh.uv && fromBase64(mesh.uv)
  if (
    !vertices ||
    !Number.isInteger(vertices) ||
    vertices > 65535 ||
    rgb.length !== xyz.length ||
    n.length !== xyz.length ||
    !Number.isInteger(mesh.bark) ||
    mesh.bark < 0 ||
    mesh.bark > vertices ||
    (coords && coords.length !== 2 * (vertices - mesh.bark)) ||
    !indices.length ||
    indices.length % 3 ||
    indices.some((i) => i >= vertices)
  )
    throw Error('Malformed dryland mesh')
  const positions = Float32Array.from(xyz, (v) => (v * unit) / 32767)
  const colors = Float32Array.from(rgb, (v) => (v / 180) ** 2)
  const normals = Float32Array.from(n, (v) => v / 127)
  const leaf = new Uint8Array(vertices)
  leaf.fill(1, mesh.bark)
  const result: DrylandShape = { positions, normals, colors, indices, leaf }
  if (coords) {
    const uv = new Float32Array(vertices * 2)
    // A white strip below the source texture keeps sampled bark opaque.
    for (let k = 0; k < mesh.bark; k++) uv[2 * k + 1] = 0.86
    for (let k = 0; k < coords.length; k++) uv[k + mesh.bark * 2] = (coords[k] / 255) * (k % 2 ? 0.5 : 1)
    result.uv = uv
  }
  return result
}
export function decodeDryland(data: PackedBank) {
  if (data.version !== 2 || data.revision !== catalog.revision) throw Error('Unexpected dryland catalogue')
  const bank = {} as DrylandBank
  for (const key of drylandKeys) {
    const m = data.models[key]
    if (
      !m ||
      m.name !== drylandNames[key] ||
      !Number.isInteger(m.id) ||
      ![m.height, m.width].every((v) => Number.isFinite(v) && v > 0 && v < 90) ||
      m.variants.length !== variantCount(key)
    )
      throw Error('Invalid dryland model ' + key)
    const unit = Math.max(m.width, m.height)
    const variants = m.variants.map(({ seed, detail, simple, solid, cutout }) => {
      const sheet = cutout ? fromBase64(cutout) : undefined
      if (
        !Number.isInteger(seed) ||
        !!sheet !== !!detail.uv ||
        !!sheet !== !!simple.uv ||
        !!sheet !== !!solid ||
        (sheet && sheet.length !== sheetSize * sheetSize * 4)
      )
        throw Error('Invalid dryland texture')
      const coarse = unpack(simple, unit)
      return {
        seed,
        detail: unpack(detail, unit),
        simple: coarse,
        solid: solid ? unpack(solid, unit) : coarse,
        cutout: sheet,
      }
    })
    bank[key] = { ...m, ...variants[0], variants }
  }
  return bank
}
