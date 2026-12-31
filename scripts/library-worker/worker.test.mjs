/* global Request, Response */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import worker, { askLibrary, origins } from './worker.mjs'

const [origin] = origins
const ask = (path = '/study-rooms', init = {}) =>
  worker.fetch(
    new Request('https://example.org' + path, { headers: { Origin: origin }, ...init }),
    {},
    { waitUntil() {} },
  )
const answer = {
  slots: [{ itemId: 11258, start: '2026-12-24 08:30:00', end: '2026-12-24 09:00:00', checksum: 'secret' }],
}
let kept, calls
beforeEach(() => {
  kept = undefined
  calls = []
  globalThis.caches = {
    default: {
      match: async () => kept?.clone(),
      put: async (_, value) => {
        kept = value
      },
    },
  }
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return Response.json(answer)
  }
})

test('passes on the free times only, and asks the library once', async () => {
  const first = await ask()
  assert.equal(first.status, 200)
  assert.equal(first.headers.get('Access-Control-Allow-Origin'), origin)
  const body = await first.text()
  assert.ok(!body.includes('secret'))
  assert.deepEqual(JSON.parse(body).rooms['11258'], [['2026-12-24T08:30', '2026-12-24T09:00']])
  assert.equal(await (await ask()).text(), body)
  assert.equal(calls.length, 1)
})
test('asks for two weeks from the campus date', async () => {
  // Still 30 December on campus.
  await askLibrary(undefined, new Date('2026-12-31T05:00:00Z'))
  const { url, init } = calls[0]
  assert.equal(url, 'https://unbc.libcal.com/spaces/availability/grid')
  assert.match(init.body, /start=2026-12-30&end=2027-01-13/)
})
test('refuses other sites, addresses and methods', async () => {
  assert.equal((await ask('/other')).status, 404)
  assert.equal((await ask('/study-rooms', { method: 'POST' })).status, 405)
  assert.equal((await ask('/study-rooms', { headers: { Origin: 'https://example.com' } })).status, 403)
  assert.equal((await ask('/study-rooms', { headers: {} })).status, 403)
  assert.equal(calls.length, 0)
})
test('says when the library does not answer, and does not keep that', async () => {
  globalThis.fetch = async () => new Response('no', { status: 503 })
  const failed = await ask()
  assert.equal(failed.status, 502)
  assert.equal(kept, undefined)
})
