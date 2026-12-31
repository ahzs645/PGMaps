/* global URL, process, fetch, AbortSignal, Buffer, console */
/** Read-only smoke test of a local or approved HTTPS deployment against the prepared XYZ snapshot. */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { tsImport } from 'tsx/esm/api'
import { reviewRelease, sourceNotes } from './review.mjs'
const { carrierGroups, carrierProviders, availableCarriers, carrierTileUrl } = await tsImport(
  '../../src/maps/networks/carrierTiles.ts',
  import.meta.url,
)
const { networkSourceLevels } = await tsImport('../../src/maps/pgdata/networkSourceLevels.ts', import.meta.url)
const [mode, ...args] = process.argv.slice(2)
const review = mode === '--review' ? await reviewRelease(args.shift(), carrierGroups) : undefined
const remote = (url) => fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' })
const request = review?.request ?? remote
function endpoint(value) {
  const url = new URL(value)
  assert.ok(
    url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)),
  )
  assert.ok(!url.username && !url.password && !url.hash && !url.search, 'Use a public base URL without credentials')
  return url
}
async function discover(site) {
  const { carrierDiscoveryPath } = await tsImport('../../src/maps/networks/useCarrierInventory.ts', import.meta.url)
  const url = endpoint(site)
  url.pathname = url.pathname.replace(/\/+$/, '') + carrierDiscoveryPath
  const response = await remote(url)
  assert.equal(response.status, 200, 'Missing site discovery file at ' + url)
  assert.match(response.headers.get('content-type') ?? '', /application\/json/i, 'Expected a JSON discovery file')
  const data = await response.json()
  const intended = JSON.parse(readFileSync('public/carrier-tiles.json', 'utf8'))
  assert.deepEqual(data, intended, 'The site must point to the reviewed service')
  assert.ok(data.service, 'Service discovery is explicitly disabled')
  return endpoint(data.service)
}
const base = review
  ? new URL('https://local.invalid/')
  : mode === '--site'
    ? await discover(args.shift())
    : endpoint(mode)
base.pathname = base.pathname.replace(/\/+$/, '') + '/'
const get = async (url, type) => {
  const response = await request(url)
  assert.equal(response.status, 200, String(url))
  assert.equal(response.headers.get('access-control-allow-origin'), '*')
  assert.ok(response.headers.get('content-type')?.startsWith(type), String(url))
  return response
}
const expected = review ? Object.keys(review.info.providers) : args
if (review) assert.equal(args.length, 0, 'Use --review with one release id')
const disabled = expected.length === 1 && expected[0] === '--disabled'
const providers = await (await get(new URL('catalog.json', base), 'application/json')).json()
assert.deepEqual(providers, availableCarriers(providers), 'Duplicate or unknown carrier')
if (disabled) assert.deepEqual(providers, [])
else {
  assert.ok(providers.length, 'Nothing enabled on this service')
  if (expected.length) assert.deepEqual([...providers].sort(), expected.sort(), 'Unexpected enabled carriers')
}
const details = await (await get(new URL('catalog.json?details=1', base), 'application/json')).json()
assert.deepEqual(details.providers, providers)
assert.deepEqual(Object.keys(details.dates).sort(), [...providers].sort())
for (const id of carrierProviders.filter((id) => !providers.includes(id))) {
  const layer = carrierGroups[id].layers[0].id
  const tile = carrierTileUrl(base.href, id, layer, { z: 4, x: 2, y: 4 })
  for (const url of [
    tile,
    new URL(id + '/output/' + (id === 'rogers' ? 'tiles/sync-manifest.json' : 'manifest.json'), base),
    ...(id === 'bell' ? [new URL('bell/output/polygons/' + layer + '.geojson.gz', base)] : []),
  ]) {
    const response = await request(url)
    assert.equal(response.status, 404, String(url))
  }
}
let tested = 0
let reviewNotes = 0
for (const provider of providers) {
  const manifest = provider === 'rogers' ? 'tiles/sync-manifest.json' : 'manifest.json'
  const prefix = provider + '/output/'
  const root = '.vite/pgmaps-network/' + prefix
  const data = await (await get(new URL(prefix + manifest, base), 'application/json')).json()
  assert.equal(details.dates[provider], data.generatedAt.slice(0, 10))
  const source = JSON.parse(readFileSync(root + manifest, 'utf8'))
  assert.equal(data.generatedAt, source.generatedAt, 'Wrong snapshot date for ' + provider)
  if (review) {
    const tiles = data.layers.reduce((total, row) => total + (row.stats.saved ?? row.stats.downloaded), 0)
    assert.equal(tiles, review.info.providers[provider], 'Inventory count differs from release manifest')
    console.log(provider, details.dates[provider], tiles, 'tiles')
    for (const note of sourceNotes(source, data, (id) => networkSourceLevels(provider, id))) {
      console.warn(provider, note)
      reviewNotes++
    }
  }
  const vector = provider === 'telus'
  for (const { id } of carrierGroups[provider].layers) {
    const layer = data.layers.find((layer) => (layer.id ?? layer.layerId) === id)
    assert.ok(layer)
    if (provider === 'bell') {
      const polygon = 'polygons/' + id + '.geojson.gz'
      const response = await get(new URL(prefix + polygon, base), 'application/gzip')
      assert.ok(Buffer.from(await response.arrayBuffer()).equals(readFileSync(root + polygon)))
    }
    const { min, max } = networkSourceLevels(provider, id)
    let staged = 0
    for (let z = min; z <= max; z++) {
      const dir = root + 'tiles/' + id + '/' + z + '/'
      const columns = readdirSync(dir).filter((n) => /^\d+$/.test(n))
      const x = columns[0]
      assert.ok(x, 'No staged tile column for ' + id + ' at level ' + z)
      const format = vector ? /^\d+\.mvt$/ : /^\d+\.png$/
      if (review)
        for (const column of columns) staged += readdirSync(dir + column).filter((name) => format.test(name)).length
      const filename = readdirSync(dir + x).find((n) => format.test(n))
      assert.ok(filename, 'No staged tile for ' + id + ' at level ' + z)
      const url = carrierTileUrl(base.href, provider, id, { z, x: Number(x), y: parseInt(filename, 10) })
      const response = await get(url, vector ? 'application/vnd.mapbox-vector-tile' : 'image/png')
      assert.ok(Buffer.from(await response.arrayBuffer()).equals(readFileSync(dir + x + '/' + filename)), url)
      tested++
    }
    if (review) assert.equal(staged, layer.stats.saved ?? layer.stats.downloaded, 'Staged count differs for ' + id)
  }
}
console.log(
  disabled
    ? 'Empty catalogue, all carrier manifests and tiles blocked.'
    : 'Verified ' + tested + ' layer and zoom combinations for ' + providers.join(', '),
)
if (reviewNotes) console.warn('Source manifests may describe partial captures. Confirm provenance before publication.')
