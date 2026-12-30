/* global fetch, AbortSignal, Buffer, console, setTimeout */
// Read-only checks. Run on demand, outside CI, against the public delivery route.
import assert from 'node:assert/strict'
import { PMTiles } from 'pmtiles'

const archive = 'canada/admin-geographies/v2025-01-01/census-divisions-2025-derived.pmtiles'
const origin = 'https://pgmaps.ahmadjalil.com'
const site = 'https://data.map.ahmad.sh/'
async function check(path, status, headers = {}, method = 'GET') {
  const result = await fetch(site + path, {
    method,
    headers: { Origin: origin, ...headers },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  assert.equal(result.status, status, method + ' ' + path + ' returned ' + result.status)
  if (status !== 403) {
    assert.equal(result.headers.get('x-pgmaps-delivery'), 'r2-budget-v1')
    assert.equal(result.headers.get('access-control-allow-origin'), '*')
  }
  return result
}
async function tile(path, range) {
  const result = await check(path, 206, { Range: 'bytes=' + range })
  assert.match(result.headers.get('access-control-expose-headers'), /content-range/i)
  const bytes = Buffer.from(await result.arrayBuffer())
  assert.equal(Number(result.headers.get('content-length')), bytes.length)
  return { bytes, headers: result.headers }
}
for (const path of [archive, 'bc/parcelmap/v1/public-land-candidates.pmtiles', 'census/bc-db.pmtiles']) {
  const { bytes, headers } = await tile(path, '0-126')
  assert.match(headers.get('content-range'), /^bytes 0-126\/[0-9]+$/)
  assert.equal(bytes.length, 127)
  assert.equal(bytes.subarray(0, 7).toString(), 'PMTiles')
  // Decode the directory and an actual tile, including nonzero range offsets.
  const file = new PMTiles(site + path)
  const { minZoom: z, centerLon, centerLat } = await file.getHeader()
  assert.ok((await file.getMetadata()).vector_layers?.length)
  let found = false
  for (const [lon, lat] of [
    [centerLon, centerLat],
    [-122.75, 53.91],
    [-123.12, 49.28],
  ]) {
    const x = Math.floor(((lon + 180) / 360) * 2 ** z)
    const y = Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z)
    if ((await file.getZxy(z, x, y))?.data.byteLength) {
      found = true
      break
    }
  }
  assert.ok(found, 'Expected a tile near the archive center, Prince George or Vancouver in ' + path)
}
const head = await check(archive, 200, {}, 'HEAD')
const size = Number(head.headers.get('Content-Length'))
assert.ok(size > 127 && head.headers.has('ETag'))
await check(archive, 304, { 'If-None-Match': head.headers.get('ETag') })
const options = await check(
  archive,
  204,
  { 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'range,if-none-match' },
  'OPTIONS',
)
assert.match(options.headers.get('Access-Control-Allow-Headers'), /range|\*/i)
const suffix = await tile(archive, '-8')
assert.equal(suffix.bytes.length, 8)
assert.deepEqual((await tile(archive, String(size - 8) + '-')).bytes, suffix.bytes)
assert.deepEqual((await tile(archive, String(size - 8) + '-' + size)).bytes, suffix.bytes)
await check(archive, 416, { Range: 'bytes=' + size + '-' })
await check(archive, 416, { Range: 'bytes=10-5' })
const path = archive + '?pgmaps-smoke=' + Date.now()
const cold = await tile(path, '0-126')
assert.equal(cold.headers.get('X-PGMaps-Cache'), 'MISS')
let warm
for (let i = 0; i < 4; i++) {
  await new Promise((resolve) => setTimeout(resolve, 500))
  warm = await tile(path, '0-126')
  assert.deepEqual(warm.bytes, cold.bytes)
  assert.equal(warm.headers.get('ETag'), cold.headers.get('ETag'))
  assert.equal(warm.headers.get('Cache-Control'), cold.headers.get('Cache-Control'))
  if (warm.headers.get('X-PGMaps-Cache') === 'HIT') break
}
assert.equal(warm.headers.get('X-PGMaps-Cache'), 'HIT', 'Expected an exact range hit in the same edge location')
for (const manifest of [
  'bc/environmental-remediation/v1/map-manifest.json',
  'canue/pmtiles-v2/canue-bc-grid-v2-app-catalog.json',
  'climate/bc-climate-u6/releases/01b4b7e982f9b2e6d042/manifest.json',
  'environmental-burden/bc-enviro-screen/latest.json',
]) {
  const data = await (await check(manifest, 200)).json()
  assert.ok(data && typeof data === 'object')
}
await check('canada/pgmaps-smoke-missing.json', 404, {}, 'HEAD')
await check('canada-check/pgmaps-smoke-missing.json', 403, {}, 'HEAD')
await check('canada/pgmaps-smoke-missing.json', 403, {}, 'POST')
console.log('All six data prefixes, PMTiles cold and warm ranges, ETag, HEAD, CORS and WAF checks passed.')
