/* global Request, Response */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { tsImport } from 'tsx/esm/api'
import { sourceNotes, reviewRelease } from './review.mjs'

test('flags incomplete source metadata separately from a verified archive', async () => {
  const source = { requested: { minZoom: 4, maxZoom: 9 }, layers: [{ layerId: 'a', stats: { downloaded: 2 } }] }
  const packed = {
    layers: [
      { id: 'a', stats: { downloaded: 3 } },
      { id: 'b', stats: { saved: 4 } },
    ],
  }
  const notes = sourceNotes(source, packed, (id) => ({ min: 4, max: id === 'a' ? 9 : 10 }))
  assert.deepEqual(notes, [
    'The source manifest omits b',
    'Tile counts differ from the source run for a',
    'The release includes levels outside the requested zoom range for b',
  ])
  await assert.rejects(reviewRelease('../invalid', {}))
})
const { default: worker } = await tsImport('./worker.mjs', import.meta.url)
const { pmtilesPrefix, pmtilesTileId } = await tsImport('../../src/lib/offlinePacks/pmtiles.ts', import.meta.url)
const inventory = JSON.stringify({ providers: { bell: 1 }, dates: { bell: '2026-06-24' } })
const RELEASE = createHash('sha256').update(inventory).digest('hex').slice(0, 24)
const tile = Uint8Array.of(1, 2, 3)
function local(providers, marker = inventory, reserve = async () => ({ granted: true })) {
  const prefix = pmtilesPrefix([{ id: pmtilesTileId(4, 2, 3), length: tile.length }], {
    tileType: 'png',
    bounds: [-180, -85, 180, 85],
    minZoom: 4,
    maxZoom: 4,
    metadataLength: 0,
  })
  const data = new Uint8Array([...prefix, ...tile])
  const reads = []
  const get = async (key, options) => {
    reads.push(key)
    if (key === RELEASE + '/inventory.json') return marker ? new Response(marker) : null
    if (key !== RELEASE + '/bell/output/lte.pmtiles') return null
    const { offset, length } = options.range
    return new Response(data.slice(offset, offset + length))
  }
  const env = { PROVIDERS: providers, RELEASE, COVERAGE: { get }, READ_BUDGET: { getByName: () => ({ reserve }) } }
  return {
    reads,
    request: (path, method = 'GET') => worker.fetch(new Request('https://test.invalid/' + path, { method }), env),
  }
}
test('disabled snapshots cannot be reached by directly typing URLs', async () => {
  const { request, reads } = local([])
  assert.deepEqual(await (await request('catalog.json')).json(), [])
  assert.deepEqual(await (await request('catalog.json?details=1')).json(), { providers: [], dates: {} })
  assert.equal((await request('bell/output/tiles/lte/4/2/3.png')).status, 404)
  assert.equal((await request('bell/output/polygons/lte.geojson.gz')).status, 404)
  assert.equal(reads.length, 0)
})
test('a partial or mismatched upload is unavailable even by direct URL', async () => {
  for (const marker of [null, inventory + ' ']) {
    const { request, reads } = local(['bell'], marker)
    for (const path of [
      'catalog.json',
      'bell/output/manifest.json',
      'bell/output/tiles/lte/4/2/3.png',
      'bell/output/polygons/lte.geojson.gz',
    ]) {
      const response = await request(path)
      assert.equal(response.status, 503)
      assert.equal(response.headers.get('cache-control'), 'no-store')
    }
    assert.ok(reads.every((key) => key.endsWith('/inventory.json')))
  }
})
test('the marker restricts even a broader allowlist, with one cached read per release', async () => {
  const { request, reads } = local(['bell', 'rogers'])
  assert.deepEqual(await (await request('catalog.json?details=1')).json(), {
    providers: ['bell'],
    dates: { bell: '2026-06-24' },
  })
  assert.equal((await request('rogers/output/tiles/4g/4/2/3.png')).status, 404)
  assert.deepEqual(reads, [RELEASE + '/inventory.json'])
})
test('only a listed layer, extension and valid coordinate can read R2', async () => {
  const { request, reads } = local(['bell'])
  for (const path of [
    'inventory.json',
    'bell/output/lte.pmtiles',
    'bell/output/tiles/lte/3/0/0.png',
    'bell/output/tiles/lte/4/16/2.png',
    'bell/output/tiles/lte/4/2/3.mvt',
    'bell/output/tiles/missing/4/2/3.png',
    'rogers/output/tiles/4g/4/2/3.png',
    'bell/output/%2e%2e/inventory.json',
  ])
    assert.equal((await request(path)).status, 404, path)
  assert.equal((await request('catalog.json', 'POST')).status, 405)
  assert.equal((await request('catalog.json', 'OPTIONS')).status, 204)
  assert.equal(reads.length, 0)
  assert.deepEqual(await (await request('catalog.json')).json(), ['bell'])
})
test('serves only the requested bytes, a blank image in sparse areas, and a distinct error on storage failure', async () => {
  const { request } = local(['bell'])
  const tilePath = 'bell/output/tiles/lte/4/2/3.png'
  const r = await request(tilePath)
  assert.equal(r.headers.get('access-control-allow-origin'), '*')
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), tile)
  assert.equal((await request(tilePath, 'HEAD')).body, null)
  const sparse = await request('bell/output/tiles/lte/4/2/4.png')
  assert.equal(sparse.status, 200)
  assert.equal(new DataView(await sparse.arrayBuffer()).getUint32(16), 256)
  const failed = await request('bell/output/tiles/hspa/4/2/3.png')
  assert.equal(failed.status, 503)
  assert.equal(failed.headers.get('cache-control'), 'no-store')
})

test('a carrier tile cannot read the archive after using the last grant on the marker', async () => {
  let grants = 1
  const { request, reads } = local(['bell'], inventory, async () => ({ granted: grants-- > 0 }))
  const result = await request('bell/output/tiles/lte/4/2/3.png')
  assert.equal(result.status, 503)
  assert.equal(result.headers.get('Retry-After'), '60')
  assert.deepEqual(reads, [RELEASE + '/inventory.json'])
})
