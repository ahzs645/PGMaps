// The build-time input to SmartImposter's deterministic CPU baker.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { buildBcLandscapeModels, type SmartImposterModel } from '../../src/pages/dev-forestry/bcLandscapeModels'
import { CONE_BASE_DIAMETER, TREE_DRAWING_IDS, type TreeDrawingId } from '../../src/pages/dev-forestry/forest'
import { drawingPalette } from '../../src/pages/dev-forestry/impostor'
import { bakedTreeMesh } from '../../src/pages/dev-forestry/impostorBake'
import { buildSpraySheet } from '../../src/lib/trees/treeSprays'
import type { SurveyMesh } from '../trees/survey-conifer'
import { loadRelease, version } from './forest-tree-lab'

const sync = process.argv.includes('--sync')
const required = sync || process.env.PGMAPS_TREE_LAB_REQUIRED === '1'
const sourceDirectory = process.env.PGMAPS_SMARTIMPOSTER_MODELS_DIR
if (required && sourceDirectory)
  throw new Error('Cannot override SmartImposter models in a pinned Forest Tree Lab build.')
const release = await loadRelease(required)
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
  const key = `${drawing}-${variant}`
  const shared = release?.models.get(key)
  if (shared) assert.equal(release?.slots.get(key), id, `Wrong atlas slot for ${key}`)
  const isShrub = drawing === 'shrub'
  return {
    id,
    kind: isShrub ? 1 : 0,
    height: isShrub ? 3.5 : 16,
    width: isShrub ? 3.5 : 6,
    cull: isShrub ? 650 : 0,
    lodScale: isShrub ? 0.35 : 1,
    atlasResolution: isShrub ? 32 : 64,
    ...(shared ? JSON.parse(shared.toString()) : nativeMesh(drawing, variant)),
  }
}

function nativeMesh(drawing: TreeDrawingId, variant: number) {
  const { attributes, indices } = bakedTreeMesh(drawing, variant, { branchlets: true })
  return {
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
if (release) {
  for (const drawing of TREE_DRAWING_IDS)
    for (const variant of [0, 1]) {
      const key = `${drawing}-${variant}`
      assert(
        release.models.get(key)?.equals(Buffer.from(JSON.stringify(nativeMesh(drawing, variant)))),
        `Native drawing drift: ${key}`,
      )
    }
  assert.equal(release.width, width)
  assert.equal(release.height, height)
  assert(release.spray.equals(Buffer.from(data)), 'Foliage sheet drift')
}
const spray = { width, height, data: Array.from(release?.spray ?? data) }
if (release && !sourceDirectory) {
  // Node 22 (Pages) and 24 (the release) differ by <5e-16 in positions/normals
  // of five locally generated ground plants. All 62 models match at float32.
  // Keep exact raw pins. The worker manifest must still match this build's actual bytes.
  const node22Hash = 'ad9af0ce8a90badc61e78143b334a7f2fd866a08eeedbca78d9fa2a5248a0775'
  const actual = createHash('sha256').update(JSON.stringify({ models, spray })).digest('hex')
  assert(
    actual === release.modelHash || (version === 'v0.1.0' && actual === node22Hash),
    `Unexpected SmartImposter atlas inputs: ${actual}`,
  )
}

// TreeGen's trees for surveyed crowns (scripts/trees/bake-survey.ts), last, and named: no species is drawn as them.
const survey = JSON.parse(
  gunzipSync(readFileSync(new URL('../trees/survey-trees.json.gz', import.meta.url))).toString(),
) as { trees: (SurveyMesh & { id: string; like: TreeDrawingId })[] }
const surveyModels: SmartImposterModel[] = survey.trees.map(({ id, like, ...mesh }) => ({
  id,
  kind: 0,
  height: 16,
  width: 6,
  cull: 0,
  lodScale: 1,
  atlasResolution: 64,
  ...mesh,
  palette: drawingPalette(like),
}))
const output = JSON.stringify({ models: [...models, ...surveyModels], spray })
if (sync && release)
  console.log(
    `Forest Tree Lab ${version}: ${release.models.size} native meshes, ${release.slots.size} SmartImposter slots, foliage sheet and worker pins verified.`,
  )
else process.stdout.write(output)
