/** Emit full Albers geometries for the independent GEOS comparison. Run via tsx. */
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import {
  addBlocks,
  assignPieces,
  buildUnits,
  emptyProject,
  mergeBlocks,
  newBlock,
  validate,
} from '../../src/pages/dev-cutblock/model'
import { projected } from '../../src/pages/dev-cutblock/projection'
import { buildFaces, explode, invalidSurface, planarArea, splitSurface } from '@pgmaps/geo-toolkit/editing'

const fc: GeoJSON.FeatureCollection = JSON.parse(gunzipSync(readFileSync(process.argv[2])).toString())
for (const f of fc.features) {
  if (f.properties?.role !== 'block' || (f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon')) continue
  const pair = f.properties.pair,
    geometry = projected(f.geometry)
  const invalid = invalidSurface(geometry)
  if (invalid) {
    console.log(JSON.stringify({ pair, invalid: invalid.message }))
    continue
  }
  const roads = fc.features.flatMap((r) =>
    r.properties?.role === 'built_road' && r.properties.pair === pair && r.geometry.type === 'LineString'
      ? [{ id: r.properties.name, temporary: false, geometry: projected(r.geometry) }]
      : [],
  )
  // Exercise real polygonization first. A road ending inside a block usually
  // cannot cut it, so use a controlled traverse for that separate edit test.
  const parts = explode(geometry)
  const faces = buildFaces(
    roads.map((r) => r.geometry),
    geometry,
  )
  const byRoad = faces.length > parts.length
  const largest = parts.reduce((a, b) => (planarArea(a) > planarArea(b) ? a : b))
  const xs = largest.coordinates[0].map(([x]) => x)
  const ys = parts.flatMap((p) => p.coordinates[0].map(([, y]) => y))
  const x = (Math.min(...xs) + Math.max(...xs)) / 2
  const pieces = byRoad
    ? faces
    : splitSurface(geometry, [
        {
          type: 'LineString',
          coordinates: [
            [x, Math.min(...ys) - 10],
            [x, Math.max(...ys) + 10],
          ],
        },
      ])
  const block = newBlock(pair, geometry)
  const divided = assignPieces(addBlocks(emptyProject(), [block]), block, pieces, [0], pair + '-B')
  const joined = mergeBlocks(divided, divided.blocks[0], divided.blocks[1])
  if (validate(joined).length || joined.blocks[1].geometry) throw Error('Invalid merge ' + pair)
  console.log(
    JSON.stringify({
      pair,
      edit: true,
      byRoad,
      parts: parts.length,
      pieces: pieces.length,
      merged: joined.blocks[0].geometry,
    }),
  )
  for (const distance of [10, 25]) {
    try {
      const result = buildUnits(newBlock(pair, geometry), roads, distance)
      console.log(JSON.stringify({ pair, distance, units: result.units }))
    } catch (error) {
      if (!(error instanceof Error && error.message.includes('misses this block'))) throw error
      console.log(JSON.stringify({ pair, distance, miss: true }))
    }
  }
}
