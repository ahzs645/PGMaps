import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, beforeEach } from 'node:test'
import { createServer } from 'vite'
import { accessFiles, accessLists, formatList, noAccess } from '../src/pages/dev-indoor-maps/accessFiles.ts'
import { indoorAccessPlugin } from './indoor-access-plugin.ts'

const folder = mkdtempSync(join(tmpdir(), 'indoor-access-'))
const files = accessLists.map((list) => join(folder, accessFiles[list]))
const link = { id: 'way', name: 'the way by A', floor: '1', from: [0, 0], to: [1, 0] }
const was = { ...noAccess, links: [link] }
// Laid out by hand, as a person might.
const texts = () => accessLists.map((list) => JSON.stringify({ version: 1, [list]: was[list] }))
const rules = {
  ...was,
  areas: [
    {
      id: 'hall',
      name: 'A hallway',
      floor: '2',
      ring: [
        [0, 0],
        [2, 0],
        [2, 1],
      ],
      mode: 'closed',
    },
  ],
}
const plugin = indoorAccessPlugin({ folder })
const hashNow = () => {
  const hash = createHash('sha256')
  for (const file of files) hash.update(readFileSync(file))
  return hash.digest('hex')
}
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
beforeEach(() => texts().forEach((text, i) => writeFileSync(files[i], text)))

const own = { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }
function ask(method, { body, headers = own } = {}) {
  return new Promise((done, fail) => {
    const sent = request(
      { host: '127.0.0.1', port, path: '/maps/__dev_indoor_access', method, headers },
      async (res) => {
        let read = ''
        for await (const chunk of res) read += chunk
        done({ status: res.statusCode, read, json: () => JSON.parse(read) })
      },
    )
    sent.on('error', fail)
    sent.end(typeof body === 'object' ? JSON.stringify(body) : body)
  })
}
const unchanged = () => {
  assert.deepEqual(
    files.map((file) => readFileSync(file, 'utf8')),
    texts(),
  )
  assert.deepEqual(
    readdirSync(folder).filter((name) => name.includes('.saving')),
    [],
  )
}

test('saves the lists that changed and leaves the other files alone', async () => {
  const first = hashNow()
  const reply = await ask('PUT', { body: { hash: first, rules: { version: 1, ...rules } } })
  assert.equal(reply.status, 200, reply.read)
  const areas = files[accessLists.indexOf('areas')]
  assert.equal(readFileSync(areas, 'utf8'), formatList('areas', rules))
  files.forEach((file, i) => file === areas || assert.equal(readFileSync(file, 'utf8'), texts()[i]))
  assert.equal(reply.json().hash, hashNow())
  assert.equal((await ask('PUT', { body: { hash: first, rules: { version: 1, ...rules } } })).status, 409)
  const update = () => plugin.handleHotUpdate({ file: areas, read: () => readFileSync(areas, 'utf8') })
  assert.deepEqual(await update(), [])
  writeFileSync(areas, '{}')
  assert.equal(await update(), undefined)
})
test('refuses rules that cannot be right', async () => {
  const hash = hashNow()
  const version = 1
  for (const [body, status, message] of [
    [{ hash, rules: { version, groups: [] } }, 422],
    [{ hash, rules: { version, ...rules, areas: [{ ...rules.areas[0], mode: 'open' }] } }, 422, /mode/],
    [{ hash, rules: { version, doors: [{ id: 'a', name: 'a', at: { link: 'way' }, access: 'fob' }] } }, 422, /link/],
    [{ hash: 'f'.repeat(64), rules: { version, ...rules } }, 409],
    ['null', 409],
    ['{', 400],
    ['x'.repeat(1024 * 1024 + 1), 413],
  ]) {
    const reply = await ask('PUT', { body })
    assert.equal(reply.status, status)
    if (message) assert.match(reply.json().error, message)
  }
  unchanged()
})
test('answers only this computer’s own page', async () => {
  const body = { hash: hashNow(), rules: { version: 1, ...rules } }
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
