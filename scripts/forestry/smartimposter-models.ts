// The build-time input to SmartImposter's deterministic CPU baker. Use the app's
// generated meshes, so the worker can ship with its own PGMaps-derived atlases.
import { CONE_BASE_DIAMETER, TREE_DRAWING_IDS } from '../../src/pages/dev-forestry/forest'
import { drawingPalette } from '../../src/pages/dev-forestry/impostor'
import { bakedTreeMesh } from '../../src/pages/dev-forestry/impostorBake'
import { buildSpraySheet } from '../../src/pages/dev-forestry/treeSprays'

const models = TREE_DRAWING_IDS.map((id) => {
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
