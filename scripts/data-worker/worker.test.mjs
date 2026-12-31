/* global Request */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { cycle, initialize, notify, reserve } from './budget.mjs'
import { handle } from './gateway.mjs'

const now = Date.parse('2027-01-17T23:59:59.999Z')
function fixture(reads) {
  const db = new DatabaseSync(':memory:')
  const sql = { exec: (query, ...params) => db.prepare(query).all(...params) }
  initialize(sql)
  if (reads) sql.exec('INSERT INTO cycles VALUES (?, ?)', cycle(now).start, reads)
  const alarms = []
  return { sql, alarms, setAlarm: async (t) => alarms.push(t) }
}

test('18th UTC, year rollover, one-time migration allowance and restart', async () => {
  const storage = fixture()
  assert.deepEqual(cycle(now), { start: '2026-12-18', reset: now + 1 })
  await reserve(storage, now)
  initialize(storage.sql)
  await reserve(storage, now)
  await reserve(storage, now + 1)
  assert.deepEqual(
    storage.sql.exec('SELECT reads FROM cycles ORDER BY start').map((r) => r.reads),
    [14002, 1],
  )
  assert.equal(cycle(Date.parse('2028-03-01')).start, '2028-02-18')
})

test('one million inclusive under contention, then a new cycle', async () => {
  const storage = fixture(999_995)
  const results = await Promise.all(Array.from({ length: 100 }, () => reserve(storage, now)))
  assert.equal(results.filter((r) => r.granted).length, 5)
  assert.equal(storage.sql.exec('SELECT reads FROM cycles')[0].reads, 1_000_000)
  assert.deepEqual(await reserve(storage, now), { granted: false, reset: now + 1 })
  assert.deepEqual(await reserve(storage, now + 1), { granted: true })
})

test('both warnings are queued once, survive failed delivery and retry across cycles', async () => {
  const storage = fixture(499_998)
  for (const before of [499_998, 799_998]) {
    storage.sql.exec('UPDATE cycles SET reads=?', before)
    await reserve(storage, now)
    assert.equal(storage.alarms.length, before === 499_998 ? 0 : 1)
    await reserve(storage, now)
    await reserve(storage, now)
  }
  assert.deepEqual(storage.alarms, [now + 1000, now + 1000])
  const sent = []
  const env = {
    ALERT_TO: 'ops@example.invalid',
    EMAIL: {
      send: async (m) => {
        if (m.subject.includes('500,000')) throw Error('offline')
        sent.push(m)
      },
    },
  }
  await notify(storage, env, now)
  assert.equal(sent.length, 1)
  assert.match(sent[0].subject, /800,000/)
  assert.equal(storage.alarms.at(-1), now + 900_000)
  initialize(storage.sql)
  env.EMAIL.send = async (m) => sent.push(m)
  await notify(storage, env, now + 900_000)
  await notify(storage, env, now + 1_800_000)
  assert.equal(sent.length, 2)
  assert.match(sent[1].subject, /500,000/)
  assert.equal(sent[1].to, env.ALERT_TO)
  assert.match(sent[1].text, /2027-01-18T00:00:00/)
  assert.equal(storage.sql.exec('SELECT * FROM pending').length, 0)
})

const url = 'https://data.map.ahmad.sh/bc/tiles.pmtiles'
function setup() {
  const calls = [],
    pending = [],
    entries = new Map()
  const meta = {
    size: 100,
    httpEtag: '"etag"',
    uploaded: new Date(0),
    writeHttpMetadata: (h) => h.set('Cache-Control', 'public,max-age=300'),
  }
  const env = {
    READ_BUDGET: {
      getByName: (name) => {
        assert.equal(name, 'pgmaps')
        return {
          reserve: async () => {
            calls.push('reserve')
            return { granted: true }
          },
        }
      },
    },
    MAPS: {
      head: async () => {
        calls.push('head')
        return meta
      },
      get: async (_, opts) => {
        calls.push('get')
        if (opts.onlyIf.has('If-None-Match')) return meta
        return { ...meta, range: opts.range, body: 'PMTiles' }
      },
    },
  }
  const cache = {
    match: async (req) => entries.get(req.url)?.clone(),
    put: async (req, res) => {
      assert.equal(res.status, 200)
      res.headers.set('Cache-Control', 'max-age=14400')
      entries.set(req.url, res)
    },
  }
  const request = async (headers = {}, method = 'GET', path = url) => {
    const result = await handle(
      new Request(path, { method, headers }),
      env,
      { waitUntil: (p) => pending.push(p) },
      cache,
    )
    await Promise.all(pending)
    return result
  }
  return { calls, env, request }
}
test('warm slices retain 206, original freshness and CORS even at cutoff, without poisoning a whole file or another query', async () => {
  const { calls, env, request } = setup()
  const h = { Range: 'bytes=0-6' }
  const cold = await request(h)
  assert.equal(cold.status, 206)
  assert.equal(await cold.text(), 'PMTiles')
  env.READ_BUDGET = { getByName: () => ({ reserve: async () => ({ granted: false, reset: Date.now() + 1000 }) }) }
  const hit = await request(h)
  assert.equal(hit.status, 206)
  assert.equal(hit.headers.get('X-PGMaps-Cache'), 'HIT')
  assert.equal(hit.headers.get('Content-Range'), 'bytes 0-6/100')
  assert.equal(hit.headers.get('Content-Length'), '7')
  assert.equal(hit.headers.get('Access-Control-Allow-Origin'), '*')
  assert.equal(hit.headers.get('Cache-Control'), 'public,max-age=300')
  assert.equal(await hit.text(), 'PMTiles')
  for (const response of [
    await request(),
    await request(h, 'GET', url + '?v=2'),
    await request({ Range: 'bytes=8-10' }),
  ]) {
    assert.equal(response.status, 503)
    assert.equal(response.headers.get('Retry-After'), '60')
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
  }
  assert.deepEqual(calls, ['reserve', 'get'])
})
test('reject invalid requests, counter failures and malformed grants before R2', async () => {
  const { env, calls, request } = setup()
  assert.equal((await request({}, 'OPTIONS')).status, 204)
  assert.equal((await request({}, 'PUT')).status, 405)
  for (const path of ['https://example.org/bc/x', url.replace('/bc/', '/other/'), url.replace('tiles', '..%2Ftiles')])
    assert.equal((await request({}, 'GET', path)).status, 403)
  for (const Range of ['bytes=-', 'bytes=-0', 'bytes=1-0', 'bytes=2-3,6-7', 'bytes=99999999999999999-'])
    assert.equal((await request({ Range })).status, 416)
  for (const binding of [
    undefined,
    { getByName: () => ({ reserve: async () => ({}) }) },
    {
      getByName: () => {
        throw Error('offline')
      },
    },
  ]) {
    env.READ_BUDGET = binding
    assert.equal((await request({}, 'HEAD')).status, 503)
    assert.equal((await request()).status, 503)
  }
  assert.deepEqual(calls, [])
})
test('HEAD, revalidation and If-Range each reserve before every origin read', async () => {
  const { calls, request } = setup()
  assert.equal((await request({}, 'HEAD')).headers.get('Content-Length'), '100')
  assert.equal((await request({ 'If-None-Match': '"etag"' })).status, 304)
  assert.equal((await request({ 'If-Range': '"etag"', Range: 'bytes=0-6' })).status, 206)
  assert.deepEqual(calls, ['reserve', 'head', 'reserve', 'get', 'reserve', 'head', 'reserve', 'get'])
})
