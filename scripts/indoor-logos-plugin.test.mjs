import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, beforeEach } from 'node:test'
import { createServer } from 'vite'
import { indoorLogosPlugin } from './indoor-logos-plugin.ts'

const root = mkdtempSync(join(tmpdir(), 'indoor-logos-'))
const read = (name) => readFileSync(join(root, name), 'utf8')
const plugin = indoorLogosPlugin({ folder: root })
const hashNow = () =>
  createHash('sha256')
    .update(read('sizes.json') + '\n' + read('sources.json'))
    .digest('hex')
const svg = (title) => ({ type: 'svg', data: `<svg viewBox="0 0 9 9"><title>${title}</title></svg>` })
// The start of a WebP file is enough for the check.
const webp = { type: 'webp', data: Buffer.from('RIFF1234WEBP').toString('base64') }
let server
let port
before(async () => {
  server = await createServer({
    configFile: false,
    root,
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
  rmSync(root, { recursive: true })
})
const start = {
  'sizes.json': '{}\n',
  'sources.json': '{\n  "fern": "Its members"\n}\n',
  'fern.svg': svg('fern').data,
  'fern-mark.svg': svg('leaf').data,
}
beforeEach(() => {
  for (const name of readdirSync(root)) if (/\.(svg|webp|png|json)$/.test(name)) rmSync(join(root, name))
  for (const [name, text] of Object.entries(start)) writeFileSync(join(root, name), text)
})

const own = { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }
function ask(method, { body, headers = own } = {}) {
  return new Promise((done, fail) => {
    const sent = request(
      { host: '127.0.0.1', port, path: '/maps/__dev_indoor_logos', method, headers },
      async (res) => {
        let text = ''
        for await (const chunk of res) text += chunk
        done({ status: res.statusCode, read: text, json: () => JSON.parse(text) })
      },
    )
    sent.on('error', fail)
    sent.end(typeof body === 'object' ? JSON.stringify(body) : body)
  })
}
const files = () => readdirSync(root).filter((name) => name.includes('.') && !name.startsWith('.vite'))
const unchanged = () => {
  assert.deepEqual(files().sort(), Object.keys(start).sort())
  for (const [name, text] of Object.entries(start)) assert.equal(read(name), text)
}
const draft = {
  fern: { source: 'Its members', made: { lists: { how: 'own' } }, files: { lists: webp } },
  moss: {
    added: true,
    source: 'A walk',
    made: { map: { how: 'crop', box: [0, 0, 4, 4] } },
    files: { page: svg('moss'), map: svg('m') },
  },
}

test('writes the pictures and both lists, and takes away what a picture replaces', async () => {
  const hash = hashNow()
  const reply = await ask('PUT', { body: { hash, draft } })
  assert.equal(reply.status, 200, reply.read)
  assert.deepEqual(files().sort(), [
    'fern-mark.webp',
    'fern.svg',
    'moss-map.svg',
    'moss.svg',
    'sizes.json',
    'sources.json',
  ])
  assert.equal(read('moss-map.svg'), svg('m').data)
  assert.equal(readFileSync(join(root, 'fern-mark.webp')).toString('latin1'), 'RIFF1234WEBP')
  assert.deepEqual(JSON.parse(read('sizes.json')), { fern: { lists: { how: 'own' } }, moss: draft.moss.made })
  assert.deepEqual(JSON.parse(read('sources.json')), { fern: 'Its members', moss: 'A walk' })
  assert.equal(reply.json().hash, hashNow())
  // The same page twice, from before the save.
  assert.equal((await ask('PUT', { body: { hash, draft } })).status, 409)
  const update = (name) => plugin.hotUpdate.handler({ file: join(root, name) })
  for (const name of ['moss.svg', 'fern-mark.svg', 'sizes.json']) assert.deepEqual(update(name), [])
  assert.equal(update('fern.svg'), undefined)
})
test('refuses anything that is not a logo', async () => {
  const hash = hashNow()
  const page = { type: 'svg', data: '<svg viewBox="0 0 1 1"><script>1</script></svg>' }
  for (const [body, status] of [
    [{ hash, draft: { '../../fern': draft.moss } }, 422],
    [{ hash, draft: { 'fern-mark': draft.moss } }, 422],
    [{ hash, draft: { moss: { ...draft.moss, files: { page } } } }, 422],
    [{ hash, draft: { moss: { ...draft.moss, files: { page: { ...webp, type: 'png' } } } } }, 422],
    [{ hash, draft: { moss: { ...draft.moss, source: '' } } }, 422],
    [{ hash, draft: { fern: { ...draft.fern, files: { page: null } } } }, 422],
    [{ hash: 'f'.repeat(64), draft }, 409],
    ['null', 409],
    ['{', 400],
    ['x'.repeat(16 * 1024 * 1024 + 1), 413],
  ])
    assert.equal((await ask('PUT', { body })).status, status)
  unchanged()
})
test('answers only this computer’s own page', async () => {
  const body = { hash: hashNow(), draft }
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
