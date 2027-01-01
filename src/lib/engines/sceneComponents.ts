/** Additive v1 stand fields and capability-based compatibility. No DOM or network access. */
import { packageSpeciesRecord, type PackageSpeciesId } from './packageSpecies'
import type { ScenePackage } from './scenePackage'

/** What `treeComponents` reads of a stem: the road view's `TreeInstance` (`src/pages/dev-forestry/forest.ts`) is one. */
export type TreeComponentsSource = {
  crownBase?: number | null
  dbhCm?: number | null
  expansion?: number | null
  form?: 'young' | 'shrub' | null
  source?: 'regional' | 'inventory' | 'imported' | null
  /** A stem carries its position, species and size too; only the fields above are read. */
  [field: string]: unknown
}

export const ACCEPTS_STAND_COMPONENTS = 'stand-components-v1'
/** In an engine's hello: a capture's package may carry `captureBearings` (its frames' span) for the far forest. */
export const ACCEPTS_CAPTURE_BEARINGS = 'capture-bearings-v1'
export const ACCEPTS_STAND_FIELDS = 'stand-fields-v1'
export const ACCEPTS_TREE_TILE_ROUTE = 'tree-tile-route-v1'
export const LEGACY_TREE_FIELDS = ['x', 'y', 'z', 'species', 'height', 'crownWidth', 'tone'] as const
export const SCENE_TREE_FIELDS = [...LEGACY_TREE_FIELDS, 'crownBase', 'dbhCm', 'expansion', 'form', 'source'] as const
export const LEGACY_PACKAGE_SPECIES = ['pine', 'spruce', 'fir', 'douglasFir', 'aspen', 'birch'] as const

/** Values appended after the unchanged first seven fields. Crown-base zero is a valid measurement. */
export function treeComponents(tree: TreeComponentsSource): [number, number, number, number, number] {
  return [
    tree.crownBase != null && Number.isFinite(tree.crownBase) ? Math.max(0, Math.min(1, tree.crownBase)) : -1,
    tree.dbhCm != null && Number.isFinite(tree.dbhCm) && tree.dbhCm > 0 ? tree.dbhCm : 0,
    tree.expansion != null && Number.isFinite(tree.expansion) ? Math.max(1, tree.expansion) : 1,
    tree.form === 'young' ? 1 : tree.form === 'shrub' ? 2 : 0,
    tree.source === 'imported' ? 2 : tree.source === 'inventory' ? 1 : 0,
  ]
}

const accepts = (capabilities: unknown, name: string) => Array.isArray(capabilities) && capabilities.includes(name)

/**
 * In an engine's hello: it draws the species added after the first nine (western redcedar, western larch,
 * ponderosa pine, Sitka spruce, yellow-cedar, red alder, bigleaf maple, Garry oak) itself.
 */
export const ACCEPTS_BC_SPECIES = 'bc-species-v1'
/** The species a component-aware engine knew before `bc-species-v1`: the original six, then three. */
export const COMPONENT_PACKAGE_SPECIES = [...LEGACY_PACKAGE_SPECIES, 'hemlock', 'blackSpruce', 'cottonwood'] as const
/** A later species, for an engine without `bc-species-v1`: as its inventory code drew before it had a drawing. */
const COMPONENT_SPECIES_FALLBACK: Record<string, string> = {
  westernRedcedar: 'hemlock',
  westernLarch: 'douglasFir',
  ponderosaPine: 'pine',
  sitkaSpruce: 'spruce',
  yellowCedar: 'hemlock',
  redAlder: 'aspen',
  bigleafMaple: 'aspen',
  garryOak: 'aspen',
}
/** One of the three, for an engine without `stand-components-v1`. */
const LEGACY_SPECIES_FALLBACK: Record<string, string> = { hemlock: 'fir', blackSpruce: 'spruce', cottonwood: 'aspen' }

/** The species an engine draws, or null when it draws every one PGMaps sends. */
function speciesKnownBy(capabilities: unknown): readonly string[] | null {
  if (!accepts(capabilities, ACCEPTS_STAND_COMPONENTS)) return LEGACY_PACKAGE_SPECIES
  return accepts(capabilities, ACCEPTS_BC_SPECIES) ? null : COMPONENT_PACKAGE_SPECIES
}

/** The nearest species in `known`: a later species stepped back as it drew before, then as an old engine draws it. */
function nearestKnown(name: string, known: readonly string[]): string | undefined {
  let current = name
  for (const fallback of [COMPONENT_SPECIES_FALLBACK, LEGACY_SPECIES_FALLBACK]) {
    if (known.includes(current)) return current
    current = fallback[current] ?? current
  }
  return known.includes(current) ? current : undefined
}

type TreeTable = {
  fields: readonly string[]
  species: readonly string[]
  count: number
  data: ArrayLike<number>
  ids?: string[]
}

/** Whether any tree in the table is of a species `known` does not hold. */
function treesOutside(table: TreeTable, known: readonly string[]): boolean {
  const at = table.fields.indexOf('species')
  if (at < 0) return false
  const outside = table.species.map((name) => !known.includes(name))
  if (!outside.some(Boolean)) return false
  for (let i = 0; i < table.count; i++) if (outside[table.data[i * table.fields.length + at]]) return true
  return false
}

function tableForEngine<T extends TreeTable>(table: T, capabilities: unknown): T {
  const components = accepts(capabilities, ACCEPTS_STAND_COMPONENTS)
  const fields = accepts(capabilities, ACCEPTS_STAND_FIELDS)
  const known = speciesKnownBy(capabilities)
  // A component-aware engine keeps the package's list unless a tree it holds is of a later species.
  const narrow = components && known !== null && treesOutside(table, known)
  if (components && fields && !narrow) return table
  const remap = !components || narrow
  const names: readonly string[] = !components
    ? LEGACY_PACKAGE_SPECIES
    : narrow
      ? // A small scene might contain only a newly added species, with
        // none of its older equivalents. Resolve against the full palette.
        known!
      : table.species
  const into: readonly string[] = fields ? table.fields : LEGACY_TREE_FIELDS
  const from = into.map((name) => table.fields.indexOf(name))
  const speciesAt = into.indexOf('species')
  const slots = table.species.map((name) => {
    const nearest = nearestKnown(name, names)
    const slot = nearest === undefined ? -1 : names.indexOf(nearest)
    return slot >= 0 ? slot : 1
  })
  const plain = new Array<number>(table.count * into.length)
  for (let i = 0; i < table.count; i++)
    for (let j = 0; j < into.length; j++) {
      const value = table.data[i * table.fields.length + from[j]]
      plain[i * into.length + j] = j === speciesAt && remap ? (slots[value] ?? 1) : value
    }
  const result = {
    ...table,
    fields: into,
    species: names,
    data: table.data instanceof Float32Array ? Float32Array.from(plain) : plain,
  }
  if (!fields) delete result.ids
  return result as T
}

type StandGrid = NonNullable<ScenePackage['terrain']['stand']>

/** A stand palette's later species named as `known` draws them, shares of one name joined. */
function standKnownTo(stand: StandGrid, known: readonly string[]): StandGrid {
  return {
    ...stand,
    records: stand.records.map((record) => {
      const joined = new Map<string, { share: number; height: number; weight: number }>()
      for (const entry of record.species) {
        const name = nearestKnown(entry.species, known) ?? 'spruce'
        const held = joined.get(name) ?? { share: 0, height: 0, weight: 0 }
        held.share += entry.share
        if (entry.heightMeters !== undefined) {
          held.height += entry.heightMeters * entry.share
          held.weight += entry.share
        }
        joined.set(name, held)
      }
      return {
        ...record,
        species: [...joined].map(([species, held]) => ({
          species,
          share: held.share,
          ...(held.weight > 0 ? { heightMeters: held.height / held.weight } : {}),
        })),
      }
    }),
  }
}

const standOutside = (stand: StandGrid | undefined, known: readonly string[]) =>
  !!stand?.records.some((record) => record.species.some((entry) => !known.includes(entry.species)))

/** Send modern components only to a consumer that advertises them. The input is never mutated. */
export function sceneForEngine(scene: ScenePackage, capabilities: unknown): ScenePackage {
  if (scene.liveTreeTiles?.route && !accepts(capabilities, ACCEPTS_TREE_TILE_ROUTE)) {
    const { generation, size } = scene.liveTreeTiles
    scene = { ...scene, liveTreeTiles: { generation, size } }
  }
  if (scene.captureBearings && !accepts(capabilities, ACCEPTS_CAPTURE_BEARINGS)) {
    const rest = { ...scene }
    delete rest.captureBearings
    scene = rest
  }
  const components = accepts(capabilities, ACCEPTS_STAND_COMPONENTS)
  const known = speciesKnownBy(capabilities)
  const narrowStands =
    components &&
    known !== null &&
    [scene.terrain, scene.farTerrain, scene.skylineTerrain].some((posts) => standOutside(posts?.stand, known))
  const narrowTrees = components && known !== null && treesOutside(scene.trees, known)
  if (components && accepts(capabilities, ACCEPTS_STAND_FIELDS) && !narrowStands && !narrowTrees) return scene
  const grid = <G extends ScenePackage['terrain']>(posts: G): G => {
    if (!posts.stand) return posts
    if (!components) {
      const old = { ...posts }
      delete old.stand
      return old
    }
    return narrowStands ? { ...posts, stand: standKnownTo(posts.stand, known!) } : posts
  }
  const keep: readonly string[] | null = !components
    ? LEGACY_PACKAGE_SPECIES
    : narrowStands || narrowTrees
      ? known
      : null
  const species = keep
    ? {
        ...packageSpeciesRecord(keep as readonly PackageSpeciesId[]),
        ...Object.fromEntries(Object.entries(scene.species).filter(([name]) => keep.includes(name))),
      }
    : scene.species
  const models =
    !scene.models || !keep
      ? scene.models
      : Object.fromEntries(Object.entries(scene.models).filter(([name]) => keep.includes(name)))
  return {
    ...scene,
    trees: tableForEngine(scene.trees, capabilities),
    species,
    ...(models ? { models } : {}),
    terrain: grid(scene.terrain),
    ...(scene.farTerrain ? { farTerrain: grid(scene.farTerrain) } : {}),
    ...(scene.skylineTerrain
      ? { skylineTerrain: { ...grid(scene.skylineTerrain), earthCurvature: scene.skylineTerrain.earthCurvature } }
      : {}),
  }
}

/** Final captures use the same negotiated table as their scene, retaining Float32 transfer buffers. */
export function finalStandForEngine<T extends TreeTable>(stand: T, capabilities: unknown): T {
  return tableForEngine(stand, capabilities)
}
