// node --import tsx --test scripts/indoor-directory-plugin.test.mjs
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs, { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, beforeEach } from 'node:test'
import { createServer } from 'vite'
import { indoorDirectoryPlugin } from './indoor-directory-plugin'
import { buildDirectory, contactPage, formatReviewed, serialize } from './indoor-maps/directory/build.mjs'

const reviewed = {
  groups: [
    {
      id: 'pub',
      name: 'Pub',
      kind: 'food',
      url: 'https://x.ca/',
      logo: 'pub',
      rooms: [{ room: '06-254', source: 'reported', says: '6-254' }],
    },
  ],
  sections: { physics: 'academic' },
  names: { physics: 'Physics' },
}
const { directory } = buildDirectory({
  people: [],
  locations: { physics: { source: contactPage('physics'), rooms: ['10-2078'] } },
  reviewed,
  retrieved: '2026-12-22',
})
const folder = mkdtempSync(join(tmpdir(), 'indoor-directory-'))
const files = {
  reviewed: join(folder, 'organizations.json'),
  packet: join(folder, 'campus-directory.json'),
  logos: join(folder, 'logos'),
}
const plugin = indoorDirectoryPlugin(files)
const text = (file) => readFileSync(file, 'utf8')
const hashNow = () => createHash('sha256').update(readFileSync(files.reviewed)).digest('hex')
let server
let port

before(async () => {
  mkdirSync(files.logos)
  writeFileSync(join(files.logos, 'pub.svg'), '')
  writeFileSync(join(files.logos, 'pub-mark.svg'), '')
  server = await createServer({
    configFile: false,
    root: folder,
    base: '/maps/',
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true },
    // Vite's own check of the host would answer before the plugin's.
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
beforeEach(() => {
  writeFileSync(files.reviewed, formatReviewed(reviewed))
  writeFileSync(files.packet, serialize(directory))
})

const own = { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }
/** A plain request, since `fetch` does not let a test set the host. */
function ask(method, { body, headers = own, path = '/maps/__dev_indoor_directory' } = {}) {
  return new Promise((done, fail) => {
    const sent = request({ host: '127.0.0.1', port, path, method, headers }, async (res) => {
      let read = ''
      for await (const chunk of res) read += chunk
      done({ status: res.statusCode, headers: res.headers, read, json: () => JSON.parse(read) })
    })
    sent.on('error', fail)
    sent.end(typeof body === 'object' ? JSON.stringify(body) : body)
  })
}
const edited = () => {
  const next = structuredClone(reviewed)
  next.groups[0].name = 'Thirsty Moose'
  next.order = { '10-2078': ['physics'] }
  return next
}
/** Neither file changed, and nothing is left beside them. */
function unchanged() {
  assert.equal(text(files.reviewed), formatReviewed(reviewed))
  assert.equal(text(files.packet), serialize(directory))
  assert.deepEqual(
    readdirSync(folder).filter((name) => name.includes('.saving')),
    [],
  )
}

test('gives the reviewed file and its hash', async () => {
  const reply = await ask('GET', { headers: {} })
  assert.equal(reply.status, 200)
  assert.match(reply.headers['cache-control'], /no-store/)
  assert.deepEqual(reply.json(), { hash: hashNow(), reviewed })
})

test('saves an edit to both files', async () => {
  const next = edited()
  const reply = await ask('PUT', { body: { hash: hashNow(), reviewed: next } })
  assert.equal(reply.status, 200, reply.read)
  const { hash, packet } = reply.json()
  assert.equal(hash, hashNow())
  assert.equal(text(files.reviewed), formatReviewed(next))
  assert.equal(text(files.packet), serialize(packet))
  assert.equal(packet.groups[0].name, 'Thirsty Moose')
  assert.deepEqual(packet.groups[1].rooms, [{ room: '10-2078', source: contactPage('physics') }])
  assert.deepEqual(packet.order, next.order)
  assert.ok(!text(files.packet).includes('says'))
  assert.deepEqual(
    readdirSync(folder).filter((name) => name.includes('.saving')),
    [],
  )
  // The hash it gives is the one the next save needs, and the first one is spent.
  assert.equal((await ask('PUT', { body: { hash, reviewed } })).status, 200)
  assert.equal((await ask('PUT', { body: { hash, reviewed: next } })).status, 409)
})

test('does not reload the page for its own writes, only for others', async () => {
  await ask('PUT', { body: { hash: hashNow(), reviewed: edited() } })
  const update = (file) => plugin.handleHotUpdate({ file, read: () => text(file) })
  assert.deepEqual(await update(files.packet), [])
  assert.deepEqual(await update(files.reviewed), [])
  writeFileSync(files.packet, serialize(directory))
  assert.equal(await update(files.packet), undefined)
})

test('refuses an edit of an older file', async () => {
  const reply = await ask('PUT', { body: { hash: 'f'.repeat(64), reviewed: edited() } })
  assert.equal(reply.status, 409)
  assert.match(reply.json().error, /changed/)
  assert.equal((await ask('PUT', { body: { reviewed: edited() } })).status, 409)
  assert.equal((await ask('PUT', { body: 'null' })).status, 409)
  unchanged()
})

test('refuses an edit with problems and names them', async () => {
  for (const [change, field] of [
    [(r) => (r.groups[0].kind = 'shop'), 'kind'],
    [(r) => (r.groups[0].logo = 'pub-mark'), 'logo'],
    [(r) => (r.groups[0].logo = '../organizations'), 'logo'],
    // Known only once the directory is built: the pub's room is gone, and physics is no longer a group.
    [(r) => (delete r.groups[0].rooms, (r.order = { '06-254': ['pub'] })), 'order'],
    [(r) => ((r.sections.physics = null), (r.groups[0].parent = 'physics')), 'parent'],
  ]) {
    const next = structuredClone(reviewed)
    change(next)
    const reply = await ask('PUT', { body: { hash: hashNow(), reviewed: next } })
    assert.equal(reply.status, 422)
    assert.deepEqual(
      reply.json().problems.map((p) => p.field),
      [field],
    )
  }
  assert.equal((await ask('PUT', { body: { hash: hashNow(), reviewed: 'x' } })).status, 422)
  unchanged()
})

test('refuses what is not JSON, or is too long', async () => {
  const body = { hash: hashNow(), reviewed: edited() }
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'application/jsonp', ''])
    assert.equal((await ask('PUT', { body, headers: { ...own, 'content-type': type } })).status, 415, type)
  assert.equal((await ask('PUT', { body: '{' })).status, 400)
  const long = { ...body, more: 'x'.repeat(1024 * 1024) }
  assert.equal((await ask('PUT', { body: long })).status, 413)
  assert.equal((await ask('PUT', { body: long, headers: { ...own, 'transfer-encoding': 'chunked' } })).status, 413)
  unchanged()
})

test('answers only a page of this dev server on this computer', async () => {
  const body = { hash: hashNow(), reviewed: edited() }
  for (const extra of [
    { host: 'maps.example' },
    { host: '192.168.1.5:5173' },
    { 'x-forwarded-for': '10.0.0.1' },
    { 'x-forwarded-host': 'maps.example' },
    { forwarded: 'for=10.0.0.1' },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' },
  ]) {
    const headers = { ...own, ...extra }
    assert.equal((await ask('GET', { headers })).status, 404, JSON.stringify(extra))
    assert.equal((await ask('PUT', { headers, body })).status, 404, JSON.stringify(extra))
  }
  // An address typed in the browser can read, never write.
  const typed = { ...own, 'sec-fetch-site': 'none' }
  assert.equal((await ask('GET', { headers: typed })).status, 200)
  assert.equal((await ask('PUT', { headers: typed, body })).status, 404)
  assert.equal((await ask('PUT', { headers: { 'content-type': 'application/json' }, body })).status, 404)
  for (const method of ['POST', 'DELETE', 'PATCH']) assert.equal((await ask(method, { body })).status, 404, method)
  for (const more of ['/organizations.json', '/../campus-directory.json', '/%2e%2e/x'])
    assert.equal((await ask('PUT', { body, path: '/maps/__dev_indoor_directory' + more })).status, 404, more)
  unchanged()
})

test('leaves both files as they were when the second cannot be written', async () => {
  const real = fs.renameSync
  let moves = 0
  fs.renameSync = (from, to) => {
    if (to === files.packet) throw Error('The disk is full')
    moves++
    real(from, to)
  }
  syncBuiltinESMExports()
  try {
    const reply = await ask('PUT', { body: { hash: hashNow(), reviewed: edited() } })
    assert.equal(reply.status, 500)
  } finally {
    fs.renameSync = real
    syncBuiltinESMExports()
  }
  // Moved once with the edit and once to put the first file back.
  assert.equal(moves, 2)
  unchanged()
})
