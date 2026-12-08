// The build-time input to SmartImposter's deterministic CPU baker.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { CONE_BASE_DIAMETER, TREE_DRAWING_IDS } from '../../src/pages/dev-forestry/forest'
import { drawingPalette } from '../../src/pages/dev-forestry/impostor'
import { bakedTreeMesh } from '../../src/pages/dev-forestry/impostorBake'
import { buildSpraySheet } from '../../src/pages/dev-forestry/treeSprays'

const sourceDirectory = process.env.PGMAPS_SMARTIMPOSTER_MODELS_DIR
if (sourceDirectory && !statSync(sourceDirectory).isDirectory()) {
  throw new Error('PGMAPS_SMARTIMPOSTER_MODELS_DIR must name a directory')
}
const models = TREE_DRAWING_IDS.map((id) => {
  const source = sourceDirectory && join(sourceDirectory, `${id}.json`)
  if (source && existsSync(source)) {
    const model = JSON.parse(readFileSync(source, 'utf8'))
    if (model.id !== id) throw new Error(`SmartImposter model ${source} must have id ${id}`)
    return model
  }
  const { attributes, indices } = bakedTreeMesh(id, 0)
  return {
    id,
    positions: Array.from(attributes.positions.value, (value, axis) =>
      axis % 3 === 2 ? value : value / CONE_BASE_DIAMETER,
    ),
    normals: Array.from(attributes.normals.value, (value, axis) =>
      axis % 3 === 2 ? value : value * CONE_BASE_DIAMETER,
    ),
    bark: Array.from(attributes.bark?.value ?? new Float32Array(attributes.positions.value.length / 3)),
    uvs: attributes.uvs && Array.from(attributes.uvs.value),
    indices: Array.from(indices.value),
    palette: drawingPalette(id),
  }
})
const { width, height, data } = buildSpraySheet()
process.stdout.write(JSON.stringify({ models, spray: { width, height, data: Array.from(data) } }))
