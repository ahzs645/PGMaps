import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { gzipSync, gunzipSync } from 'node:zlib'
import { BC_DATA_MAPPER_ORIGIN, createBcDataResolver } from '../../../../src/lib/desktop/contract.ts'
import { createBcDataFiles, type BcCatalogue } from './bcDataFiles.ts'
import { createBcDataMapperHandler } from './bcDataMapper.ts'

const origin = 'pgmaps://app'
const city = 'citypg/test.geojson'
const regional = 'boundaries/region.json.gz'
const feed = 'survey/observations.csv'
const names = [city, regional, feed]
const url = createBcDataResolver(names)
function request(name: string, signal?: AbortSignal) {
  return new Request(url('/data/' + name)!, { headers: { origin }, signal })
}
const feature = { type: 'Feature', properties: { label: 'One' }, geometry: { type: 'Point', coordinates: [-122, 53] } }
const geo = (n: number) => Buffer.from(JSON.stringify({ type: 'FeatureCollection', features: Array(n).fill(feature) }))
const catalogue: BcCatalogue = {
  baseUrl: 'https://host.test/data',
  appUrl: 'https://app.test/data',
  files: [
    {
      name: city,
      hosted: true,
      live: true,
      shape: { kind: 'geojson', count: 10, fields: ['label'], geometry: 'Point' },
    },
    { name: regional, hosted: false, live: false, shape: { kind: 'array', count: 1 } },
    { name: feed, hosted: false, live: true, shape: { kind: 'csv', header: 'x,y' } },
  ],
}

async function setup(t: TestContext, options: Partial<Parameters<typeof createBcDataFiles>[0]> = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'mapper-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const local = path.join(root, 'data'),
    bundled = path.join(root, 'hosted')
  for (const f of catalogue.files) {
    const full = path.join(f.hosted ? bundled : local, f.name)
    await mkdir(path.dirname(full), { recursive: true })
    await writeFile(full, f.name === regional ? gzipSync('[1]') : f.name === city ? geo(10) : 'x,y\n1,2')
  }
  const files = createBcDataFiles({
    catalogue,
    local,
    bundled,
    online: () => true,
    live: async () => geo(11),
    published: async () => gzipSync('[2]'),
    ...options,
  })
  const handle = createBcDataMapperHandler(origin, async () => assert.fail(), [], files)
  return { files, handle }
}

test('the Desktop resolver and main process accept only public catalogue paths from the app', async (t) => {
  let reads = 0
  const { handle } = await setup(t, {
    live: async () => {
      reads++
      return geo(11)
    },
  })
  for (const key of ['../private', 'https://evil.test', 'projects/my.json', 'citypg/%2ftest.geojson', city + '?x=y']) {
    assert.equal(url('/data/' + key), null)
    assert.equal(
      (await handle(new Request(BC_DATA_MAPPER_ORIGIN + '/data/' + key, { headers: { origin } }))).status,
      404,
    )
  }
  assert.equal((await handle(new Request(request(city), { headers: { origin: 'https://other.test' } }))).status, 403)
  assert.equal((await handle(new Request(request(city), { method: 'POST' }))).status, 405)
  assert.equal(reads, 0)
})

test('live, published and explicitly saved modes are distinct, and no request rewrites a snapshot', async (t) => {
  let calls = 0
  const { files, handle } = await setup(t, {
    published: async (u) => {
      assert.equal(u, 'https://app.test/data/' + regional)
      calls++
      return gzipSync('[2]')
    },
  })
  const fresh = await handle(request(city))
  assert.equal(fresh.headers.get('X-PGMaps-Source'), 'live')
  assert.equal((await fresh.json()).features.length, 11)
  const updated = await handle(request(regional))
  assert.equal(updated.headers.get('X-PGMaps-Source'), 'published')
  assert.equal(String(gunzipSync(await updated.arrayBuffer())), '[2]')
  await (await handle(request(regional))).arrayBuffer()
  assert.equal(calls, 1)
  files.setEnabled(false)
  const saved = await handle(request(city))
  assert.equal(saved.headers.get('X-PGMaps-Source'), 'saved')
  assert.equal((await saved.json()).features.length, 10)
  assert.equal(String(gunzipSync(await (await handle(request(regional))).arrayBuffer())), '[1]')
  assert.match(files.report(), /saved · boundaries/)
})

test('unavailable, duplicate, short, malformed or wrong-schema reads fall back and back off', async (t) => {
  for (const live of [
    async () => {
      throw Error('repeated id')
    },
    async () => geo(7),
    async () => Buffer.from('<html>'),
    async () => Buffer.from('{"error":{"message":"fail"}}'),
    async () => Buffer.from(String(geo(10)).replaceAll('"label"', '"wrong"')),
  ]) {
    let attempts = 0
    const { handle } = await setup(t, {
      live: async () => {
        attempts++
        return live()
      },
      published: async () => Buffer.from('damaged'),
    })
    for (let i = 0; i < 2; i++) {
      const r = await handle(request(city))
      assert.equal(r.headers.get('X-PGMaps-Source'), 'fallback')
      assert.equal((await r.json()).features.length, 10)
    }
    assert.equal(attempts, 1)
    const r = await handle(request(regional))
    assert.equal(String(gunzipSync(await r.arrayBuffer())), '[1]')
  }
})

test('offline and byte range use the bundled file, without networking', async (t) => {
  let calls = 0
  const { handle } = await setup(t, {
    online: () => false,
    live: async () => {
      calls++
      return geo(11)
    },
  })
  const part = request(feed)
  part.headers.set('Range', 'bytes=0-2')
  const response = await handle(part)
  assert.equal(response.status, 206)
  assert.equal(await response.text(), 'x,y')
  assert.equal(await (await handle(request(feed))).text(), 'x,y\n1,2')
  assert.equal(calls, 0)
})

test('coalesces simultaneous reads and cancels the provider only after the last caller leaves', async (t) => {
  let calls = 0
  const reads: AbortSignal[] = []
  const { handle } = await setup(t, {
    live: async (_path, signal) => {
      reads.push(signal)
      calls++
      return await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    },
  })
  const first = new AbortController(),
    second = new AbortController()
  const a = handle(request(city, first.signal))
  const b = handle(request(city, second.signal))
  first.abort()
  await assert.rejects(a, /abort/i)
  assert.equal(reads[0].aborted, false)
  second.abort()
  await assert.rejects(b, /abort/i)
  assert.equal(calls, 1)
  assert.equal(reads[0].aborted, true)
})
