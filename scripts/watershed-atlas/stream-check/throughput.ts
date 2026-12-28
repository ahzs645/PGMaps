/** Time the shared stream screen on the public, cached UTM 10 tiles from prepare.py. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { fromArrayBuffer } from 'geotiff'
import { extractStreams } from '../../../src/lib/watershed/flow'
import { terrainNetwork } from '../../../src/lib/watershed/terrainScreen'
import type { Coordinate } from '../../../src/lib/watershed/surfaceGrid'
import { roadProjection } from '../../../src/pages/dev-forestry-roads/terrain'

const [folder, ...args] = process.argv.slice(2)
const thresholds = args.length ? args.map(Number) : [1]
assert(
  thresholds.every((t) => Number.isFinite(t) && t > 0),
  'Use positive contributing areas in hectares',
)
const index: { maptile: string }[] = JSON.parse(readFileSync(join(folder, 'tiles.json'), 'utf8'))
const projection = roadProjection(3157)

async function measure(tile: string) {
  const start = performance.now()
  const input = readFileSync(join(folder, tile + '.tif'))
  const image = await (await fromArrayBuffer(Uint8Array.from(input).buffer)).getImage()
  const [width, height] = [image.getWidth(), image.getHeight()]
  const [dx, dy] = image.getResolution()
  const [x, y] = image.getOrigin()
  assert(dx === 1 && dy === -1 && [3157, 6653].includes(Number(image.getGeoKeys().ProjectedCSTypeGeoKey)))
  const nodata = image.getGDALNoData()
  const samples = await image.readRasters({ samples: [0], interleave: true })
  assert(ArrayBuffer.isView(samples) && samples.length === width * height, 'Expected one interleaved band')
  const values = Float64Array.from(samples, (z) => (z === nodata ? NaN : z))
  const decoded = performance.now()
  const net = terrainNetwork({ origin: [x + 0.5, y - 0.5], cellM: 1, width, height, values })
  const routed = performance.now()
  let reaches = 0,
    outputBytes = 0
  for (const threshold of thresholds) {
    const lines = extractStreams(
      net.accumulation,
      net.directions,
      net.grid,
      (xy) => projection.inverse(xy) as Coordinate,
      { thresholdM2: threshold * 10000 },
    )
    reaches += lines.features.length
    outputBytes += gzipSync(JSON.stringify(lines)).length
  }
  return {
    tile,
    cells: values.length,
    missing: net.missing,
    inputBytes: input.length,
    decodeMs: decoded - start,
    routeMs: routed - decoded,
    totalMs: performance.now() - start,
    reaches,
    outputBytes,
  }
}
async function main() {
  const results = []
  for (const { maptile } of index) results.push(await measure(maptile))
  console.log(JSON.stringify({ thresholds, results }, null, 2))
}
void main()
