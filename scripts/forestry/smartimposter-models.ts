// The build-time input to SmartImposter's deterministic CPU baker.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { buildBcLandscapeModels, type SmartImposterModel } from '../../src/pages/dev-forestry/bcLandscapeModels'
import { CONE_BASE_DIAMETER, TREE_DRAWING_IDS, type TreeDrawingId } from '../../src/pages/dev-forestry/forest'
import { drawingPalette } from '../../src/pages/dev-forestry/impostor'
import { bakedTreeMesh } from '../../src/pages/dev-forestry/impostorBake'
import { buildSpraySheet } from '../../src/pages/dev-forestry/treeSprays'

const sourceDirectory = process.env.PGMAPS_SMARTIMPOSTER_MODELS_DIR
if (sourceDirectory && !statSync(sourceDirectory).isDirectory()) {
  throw new Error('PGMAPS_SMARTIMPOSTER_MODELS_DIR must name a directory')
}

/** Major mature BC species that receive a second silhouette (`${id}_v1`) to break up skyline repetition. */
const SECOND_VARIANT_SPECIES: readonly TreeDrawingId[] = [
  'pine',
  'spruce',
  'fir',
  'douglasFir',
  'aspen',
  'birch',
  'hemlock',
  'westernRedcedar',
  'ponderosaPine',
]

function loadOverride(id: string): SmartImposterModel | null {
  if (!sourceDirectory) return null
  const source = join(sourceDirectory, `${id}.json`)
  if (!existsSync(source)) return null
  const model = JSON.parse(readFileSync(source, 'utf8')) as SmartImposterModel
  if (model.id !== id) throw new Error(`SmartImposter model ${source} must have id ${id}`)
  return model
}

function buildTreeDrawingModel(drawing: TreeDrawingId, variant: number, id = drawing as string): SmartImposterModel {
  const override = loadOverride(id)
  if (override) return override
  const { attributes, indices } = bakedTreeMesh(drawing, variant, { branchlets: true })
  const isShrub = drawing === 'shrub'
  return {
    id,
    kind: isShrub ? 1 : 0,
    height: isShrub ? 3.5 : 16,
    width: isShrub ? 3.5 : 6,
    cull: isShrub ? 650 : 0,
    lodScale: isShrub ? 0.35 : 1,
    atlasResolution: isShrub ? 32 : 64,
    positions: Array.from(attributes.positions.value, (value, axis) =>
      axis % 3 === 2 ? value : value / CONE_BASE_DIAMETER,
    ),
    normals: Array.from(attributes.normals.value, (value, axis) =>
      axis % 3 === 2 ? value : value * CONE_BASE_DIAMETER,
    ),
    bark: Array.from(attributes.bark?.value ?? new Float32Array(attributes.positions.value.length / 3)),
    uvs: attributes.uvs && Array.from(attributes.uvs.value),
    indices: Array.from(indices.value),
    palette: drawingPalette(drawing),
  }
}

const treeModels: SmartImposterModel[] = TREE_DRAWING_IDS.map((id) => buildTreeDrawingModel(id, 0))
const secondVariantModels: SmartImposterModel[] = SECOND_VARIANT_SPECIES.map((id) =>
  buildTreeDrawingModel(id, 1, `${id}_v1`),
)
const landscapeModels: SmartImposterModel[] = buildBcLandscapeModels().map((model) => loadOverride(model.id) ?? model)

// Append new silhouettes so existing scene ids, including the two grass patches, stay put.
const thirdVariantSpecies: readonly TreeDrawingId[] = ['pine', 'spruce', 'douglasFir', 'fir']
const thirdVariantModels = thirdVariantSpecies.map((id) => buildTreeDrawingModel(id, 2, `${id}_v2`))
const models: SmartImposterModel[] = [...treeModels, ...secondVariantModels, ...landscapeModels, ...thirdVariantModels]
const { width, height, data } = buildSpraySheet()
process.stdout.write(JSON.stringify({ models, spray: { width, height, data: Array.from(data) } }))
