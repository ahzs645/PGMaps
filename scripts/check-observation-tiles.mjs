import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { PMTiles } from 'pmtiles'
import { createDataSourceResolver } from './lib/data-source-path.mjs'

const resolve = createDataSourceResolver(process.cwd())
const manifest = JSON.parse(readFileSync('src/lib/mapApps/observationTiles.generated.json'))
for (const [path, { file, count, fields, bytes: size }] of Object.entries(manifest)) {
  const bytes = readFileSync(resolve(path.slice('/data/'.length)))
  const { features } = JSON.parse(path.endsWith('.gz') ? gunzipSync(bytes) : bytes)
  const source = new Map(features.map(({ properties: p }) => [p.observation_id, p]))
  assert.equal(source.size, count)
  const archive = readFileSync('public/project-tiles/' + file)
  assert.equal(archive.length, size)
  assert.ok(file.endsWith('-' + createHash('sha256').update(archive).digest('hex').slice(0, 16) + '.pmtiles'))
  const tiles = new PMTiles({
    getKey: () => file,
    getBytes: async (offset, size) => ({ data: Uint8Array.from(archive.subarray(offset, offset + size)).buffer }),
  })
  const header = await tiles.getHeader()
  assert.equal(header.minZoom, 0)
  assert.equal(header.maxZoom, 10)
  for (const z of [5, 8, header.maxZoom]) {
    const ids = new Set()
    let transfer = 0
    const n = 2 ** z
    const x = (lon) => Math.floor(((lon + 180) / 360) * n)
    const y = (lat) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * n) / 2)
    for (let i = x(header.minLon); i <= x(header.maxLon); i++) {
      for (let j = y(header.maxLat); j <= y(header.minLat); j++) {
        const tile = await tiles.getZxy(z, i, j)
        if (!tile) continue
        transfer += tile.data.byteLength
        const layer = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers.observations
        for (let k = 0; k < layer.length; k++) {
          const p = layer.feature(k).properties
          const original = source.get(p.observation_id)
          assert.ok(original, 'Unexpected observation ' + p.observation_id)
          for (const key of fields) assert.equal(p[key], original[key] ?? undefined, key + ' on ' + p.observation_id)
          ids.add(p.observation_id)
        }
      }
    }
    console.log(file, 'z' + z, ids.size, 'distinct observations,', transfer, 'decoded bytes')
    if (z >= 8) assert.equal(ids.size, count)
    else assert.ok(ids.size > 0 && ids.size < count)
  }
}
