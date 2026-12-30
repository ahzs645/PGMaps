import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createBcDataMapperHandler as createHandler } from './bcDataMapper.ts'

const createBcDataMapperHandler = (origin: string, read: Parameters<typeof createHandler>[1]) =>
  createHandler(origin, read, ['pg-poles'])

const origin = 'pgmaps://app'
const url = 'pgmaps://bcdatamapper/power/pg-poles'
const headers = { origin }

test('native BCDataMapper reads only a named GET from this app', async () => {
  const reads: string[] = []
  const handle = createBcDataMapperHandler(origin, async (id, opts) => {
    assert.ok(opts?.signal)
    reads.push(id)
    return { type: 'FeatureCollection', features: [] }
  })
  for (const request of [
    new Request(url),
    new Request(url, { headers: { origin: 'https://other.test' } }),
    new Request(url, { headers, method: 'POST' }),
    ...['?where=1', '/extra', '%2F', '-unknown'].map((end) => new Request(url + end, { headers })),
    new Request('pgmaps://bcdatamapper/power/towers', { headers }),
  ])
    assert.ok((await handle(request)).status >= 400)
  const response = await handle(new Request(url, { headers }))
  assert.deepEqual(reads, ['pg-poles'])
  assert.equal(response.headers.get('access-control-allow-origin'), origin)
  assert.deepEqual(await response.json(), { type: 'FeatureCollection', features: [] })
})

test('upstream errors fail closed without leaking service details', async () => {
  const handle = createBcDataMapperHandler(origin, async () => {
    throw Error('upstream')
  })
  const response = await handle(new Request(url, { headers }))
  assert.equal(response.status, 502)
  assert.equal(await response.text(), '')
})

test('Electron custom-scheme fetches can carry just the referring app page', async () => {
  for (const source of [origin, 'http://127.0.0.1:5173']) {
    const handle = createBcDataMapperHandler(source, async () => ({ type: 'FeatureCollection', features: [] }))
    const referrer = source + '/projects/bc-power'
    assert.equal((await handle(new Request(url, { referrer }))).status, 200)
    assert.equal((await handle(new Request(url, { referrer, headers: { origin: 'https://other.test' } }))).status, 403)
    assert.equal((await handle(new Request(url, { referrer: 'pgmaps://app.other.test/' }))).status, 403)
  }
})
