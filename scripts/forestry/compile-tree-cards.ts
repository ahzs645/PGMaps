// Offline native build. Use the exact stopped-view mesh, with both original
// seeds and the calibrated CPU rasterizer. Never include source meshes in the app.
import { createHash } from 'node:crypto'
import { gzipSync, gunzipSync } from 'node:zlib'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { TREE_DRAWING_IDS, drawingSpecies } from '../../src/pages/dev-forestry/forest'
import { BAKED_VARIANTS, bakedTreeMesh, bakeImpostorAtlas } from '../../src/pages/dev-forestry/impostorBake'
import { buildSpraySheet } from '../../src/pages/dev-forestry/treeSprays'
import { drawingPalette } from '../../src/pages/dev-forestry/impostor'

const destination = 'src/pages/dev-forestry/treeCards.generated'
const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const start = performance.now()
const atlas = bakeImpostorAtlas()
const raw = Buffer.concat([Buffer.from(atlas.image!.data), Buffer.from(atlas.surface!.data)])
const compressed = gzipSync(raw, { level: 6 })
if (!gunzipSync(compressed).equals(raw)) throw Error('Atlas round trip failed')
const sha256 = hash(compressed)
const file = 'cards-v1-' + sha256 + '.bin'
const models = TREE_DRAWING_IDS.flatMap((drawing) =>
  Array.from({ length: BAKED_VARIANTS }, (_, variant) => {
    const { attributes, indices } = bakedTreeMesh(drawing, variant)
    const source = createHash('sha256')
    for (const attribute of [attributes.positions, attributes.normals, attributes.bark, attributes.uvs, indices]) {
      if (!attribute) throw new Error('Incomplete tree mesh ' + drawing)
      const a = attribute.value
      source.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
    }
    source.update(JSON.stringify(drawingPalette(drawing)))
    return {
      drawing,
      species: drawingSpecies(drawing),
      variant,
      triangles: indices.value.length / 3,
      block: atlas.speciesBlock![drawing],
      row: atlas.speciesRow[drawing],
      sourceSha256: source.digest('hex'),
    }
  }),
)
const manifest = {
  version: 1,
  file,
  sha256,
  rawSha256: hash(raw),
  bytes: compressed.length,
  spraySha256: hash(new Uint8Array(buildSpraySheet().data)),
  azimuths: atlas.azimuths,
  cellWidth: atlas.cellWidth,
  cellHeight: atlas.cellHeight,
  models,
}
mkdirSync(destination, { recursive: true })
writeFileSync(destination + '/' + file, compressed)
writeFileSync(destination + '/index.json', JSON.stringify(manifest, null, 2) + '\n')
for (const name of readdirSync(destination))
  if (/^cards-v1-[0-9a-f]{64}\.bin$/.test(name) && name !== file) rmSync(destination + '/' + name)
console.log(
  'Native tree cards',
  models.length,
  'sources',
  atlas.azimuths,
  'views each',
  compressed.length,
  'bytes',
  sha256,
  Math.round(performance.now() - start),
  'ms',
)
