import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, beforeEach } from 'node:test'
import { createServer } from 'vite'
import { formatPlan } from '../src/pages/dev-indoor-maps/planLayers.ts'
import { indoorPlanPlugin } from './indoor-plan-plugin.ts'

const folder = mkdtempSync(join(tmpdir(), 'indoor-plan-'))
const file = join(folder, 'campus-plan.json')
// Made up, not on campus.
const tree = { id: 'tree-1', kind: 'tree', status: 'proposed', radius: 4, shape: { point: [-122.81, 53.89] } }
const stop = { id: 'stop-1', kind: 'bus-stop', status: 'existing', name: 'Stop', shape: { point: [-122.82, 53.89] } }
const empty = { features: [tree], buildings: { '03': { use: 'academic' } } }
const next = { features: [{ ...tree, radius: 5 }, stop], buildings: { '03': { use: 'administration', heat: 'core' } } }
const plan = JSON.parse(formatPlan(next))
const plugin = indoorPlanPlugin({ file })
const hashNow = () => createHash('sha256').update(readFileSync(file)).digest('hex')
let server
let port
before(async () => {
  server = await createServer({
    configFile: false,
    root: folder,
    base: '/maps/',
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, allowedHosts: true, watch: null, ws: false, hmr: false },
    plugins: [plugin],
  })
  await server.listen()
  port = server.httpServer.address().port
})
after(async () => {
  await server.close()
  rmSync(folder, { recursive: true })
})
beforeEach(() => writeFileSync(file, formatPlan(empty)))

const own = { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }
function ask(method, { body, headers = own } = {}) {
  return new Promise((done, fail) => {
    const sent = request({ host: '127.0.0.1', port, path: '/maps/__dev_indoor_plan', method, headers }, async (res) => {
      let read = ''
      for await (const chunk of res) read += chunk
      done({ status: res.statusCode, read, json: () => JSON.parse(read) })
    })
    sent.on('error', fail)
    sent.end(typeof body === 'object' ? JSON.stringify(body) : body)
  })
}
const unchanged = () => {
  assert.equal(readFileSync(file, 'utf8'), formatPlan(empty))
  assert.deepEqual(
    readdirSync(folder).filter((name) => name.includes('.saving')),
    [],
  )
}

test('saves the layers once, and gives the hash for the next save', async () => {
  const first = hashNow()
  const reply = await ask('PUT', { body: { hash: first, plan } })
  assert.equal(reply.status, 200, reply.read)
  assert.equal(readFileSync(file, 'utf8'), formatPlan(next))
  assert.equal(reply.json().hash, hashNow())
  assert.equal((await ask('PUT', { body: { hash: first, plan } })).status, 409)
  const update = () => plugin.handleHotUpdate({ file, read: () => readFileSync(file, 'utf8') })
  assert.deepEqual(await update(), [])
  writeFileSync(file, formatPlan(empty))
  assert.equal(await update(), undefined)
})
test('refuses anything that is not the layers in order', async () => {
  for (const [body, status] of [
    [{ hash: hashNow(), plan: { groups: [] } }, 422],
    [{ hash: hashNow(), plan: { ...plan, buildings: { '03': { use: 'x' } } } }, 422],
    [{ hash: 'f'.repeat(64), plan }, 409],
    ['null', 409],
    ['{', 400],
    ['x'.repeat(4 * 1024 * 1024 + 1), 413],
  ])
    assert.equal((await ask('PUT', { body })).status, status)
  unchanged()
})
test('answers only this computer’s own page', async () => {
  const body = { hash: hashNow(), plan }
  for (const headers of [
    { ...own, 'sec-fetch-site': 'cross-site' },
    { ...own, host: 'maps.example' },
    { ...own, 'x-forwarded-for': '10.0.0.2' },
    { 'content-type': 'application/json' },
  ])
    assert.equal((await ask('PUT', { body, headers })).status, 404)
  assert.equal((await ask('GET')).status, 404)
  assert.equal((await ask('PUT', { body, headers: { ...own, 'content-type': 'text/plain' } })).status, 415)
  unchanged()
})
