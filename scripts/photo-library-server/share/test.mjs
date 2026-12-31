import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { photoLibraryServer } from '../server.mjs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import sharp from 'sharp'
import { gateway } from './server.mjs'

const listen = async (server) => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return 'http://127.0.0.1:' + server.address().port
}
test('public projection, server permissions, upload, camera editing and recoverable removal', async (t) => {
  const data = await mkdtemp(join(tmpdir(), 'campus-check-'))
  const visitor = '/unbc-visitor/' + '1'.repeat(64)
  const app = createServer((req, res) => {
    if (req.url === '/')
      return res.end(
        '<html><head><meta name="pgmaps-public-photos" content="off" /><script>init()</script></head></html>',
      )
    if (req.url.startsWith(visitor + '/')) return res.end('public campus file')
    if (req.url === '/assets/map.js' && !req.headers.cookie) {
      res.setHeader('content-type', 'text/javascript')
      return res.end('map()')
    }
    res.writeHead(404).end()
  })
  const library = photoLibraryServer({ data, upstream: await listen(app) })
  const origin = (await listen(library)) + '/photo-library/unbc/'
  const editor = randomBytes(32).toString('hex'),
    manager = randomBytes(32).toString('hex')
  const hash = (s) => createHash('sha256').update(s).digest('hex')
  const keys = { editor: hash(editor), manager: hash(manager) }
  const server = gateway({ origin, host: 'campus.test', keys: () => keys })
  const base = await listen(server)
  t.after(async () => {
    server.close()
    library.close()
    app.close()
    await rm(data, { recursive: true })
  })
  const post = async (d) => {
    const r = await fetch(origin + 'records', { method: 'POST', body: JSON.stringify(d) })
    assert.equal(r.status, 200)
  }
  const rows = async () => (await (await fetch(origin + 'records')).json()).photos
  const img = await sharp({ create: { width: 120, height: 90, channels: 3, background: '#345678' } })
    .withMetadata()
    .jpeg()
    .toBuffer()
  await post({
    photos: [
      {
        id: 'one',
        name: 'private.jpg',
        camera: { lat: 53.89, lng: -122.81, bearing: 140, pitch: 2, roll: 2, hfov: 69, altitudeMeters: 770 },
        check: 'good',
        phone: {},
        notes: 'hidden',
        title: 'Internal',
        fix: {},
        credit: 'owner',
      },
    ],
  })
  for (const kind of ['files', 'pictures']) await fetch(origin + kind + '/one', { method: 'PUT', body: img })
  const call = async (path, method = 'GET', data, cookie = '', source = 'https://campus.test') => {
    // node:http lets the fixture set an explicit Host on its loopback request.
    const { request } = await import('node:http')
    const binary = Buffer.isBuffer(data)
    const payload = method === 'GET' ? '' : binary ? data : (JSON.stringify(data) ?? '')
    return new Promise((resolve, reject) => {
      const req = request(
        base + path,
        {
          method,
          headers: {
            host: 'campus.test',
            cookie,
            'Content-Length': Buffer.byteLength(payload),
            origin: source,
            'Content-Type': binary ? 'image/jpeg' : 'application/json',
          },
        },
        (res) => {
          const b = []
          res.on('data', (c) => b.push(c))
          res.on('end', () =>
            resolve({
              code: res.statusCode,
              cookie: res.headers['set-cookie']?.[0],
              body:
                res.headers['content-type'] === 'application/json' ? JSON.parse(Buffer.concat(b)) : Buffer.concat(b),
            }),
          )
        },
      )
      req.on('error', reject)
      req.end(payload)
    })
  }
  assert.equal((await call('/')).code, 302)
  const page = await call('/dev/indoor-maps?view=photos')
  assert.equal(page.code, 200)
  assert.match(page.body.toString(), /pgmaps-public-photos" content="1"/)
  assert.doesNotMatch(page.body.toString(), /pgmaps-photo-library/)
  assert.match(page.body.toString(), /<script nonce=/)
  assert.equal((await call('/assets/map.js?cache=1', 'GET', undefined, 'private=1')).body.toString(), 'map()')
  assert.equal((await call('/unknown')).code, 404)
  for (const file of ['campus.js', 'assets/scene.worker-abc.js', 'assets/1-file.bin'])
    assert.equal((await call(visitor + '/' + file)).code, 200)
  assert.equal((await call(visitor + '/records')).code, 404)
  const feed = async () => (await call('/api/photos')).body
  const p = (await feed())[0]
  assert.deepEqual(
    Object.keys(p).sort(),
    [
      'id',
      'version',
      'lat',
      'lng',
      'level',
      'bearing',
      'pano',
      'check',
      'pitch',
      'altitudeMeters',
      'roll',
      'hfov',
    ].sort(),
  )
  assert.equal((await sharp((await call('/image/large/one')).body).metadata()).exif, undefined)
  for (const path of [
    '/photo-library/unbc/records',
    '/photo-library/-/immich',
    '/image/large/missing',
    '/photo-library/',
  ])
    assert.equal((await call(path)).code, 404)
  const update = {
    version: p.version,
    lat: 53.891,
    lng: -122.812,
    level: '1',
    title: 'New',
    building: 'New',
    bearing: 32,
    pitch: -4,
  }
  const single = '/api/photos/one'
  for (const method of ['GET', 'PATCH', 'DELETE']) assert.equal((await call(single, method, update)).code, 403)
  assert.equal((await call('/api/photos', 'POST', img)).code, 403)
  const sign = (key) => call('/api/session', 'POST', { key })
  assert.equal((await sign('x'.repeat(40))).code, 401)
  const login = await sign(editor),
    e = login.cookie.split(';')[0]
  assert.match(login.cookie, /Secure; HttpOnly; SameSite=Strict/)
  assert.equal(login.body.role, 'editor')
  assert.equal((await call(single, 'PATCH', update, e, 'https://other.test')).code, 403)
  assert.equal((await call(single, 'DELETE', { version: p.version, confirm: 'one' }, e)).code, 403)
  assert.equal((await call(single, 'PATCH', { ...update, gone: { photos: ['one'] } }, e)).code, 400)
  assert.equal((await call(single, 'PATCH', { ...update, lat: 0 }, e)).code, 400)
  assert.equal((await call(single, 'PATCH', update, e)).code, 200)
  assert.equal((await call(single, 'PATCH', update, e)).code, 409)
  const [saved] = await rows()
  assert.equal(saved.camera.bearing, 32)
  assert.equal(saved.title, 'New')
  assert.equal(saved.notes, 'hidden')
  assert.equal(saved.camera.roll, 2)
  assert.equal((await call('/api/photos', 'POST', Buffer.from('bad image'), e)).code, 415)
  const added = await call('/api/photos', 'POST', img, e)
  assert.equal(added.code, 200)
  assert.equal((await rows()).length, 2)
  assert.equal((await call('/image/small/' + added.body.id)).code, 200)
  const m = (await sign(manager)).cookie.split(';')[0]
  const v = (await feed())[0].version
  assert.equal((await call(single, 'DELETE', { version: v }, m)).code, 400)
  assert.equal((await call(single, 'DELETE', { version: v, confirm: 'one' }, m)).code, 200)
  assert.equal((await rows()).length, 1)
  assert.equal((await call('/image/large/one')).code, 404)
  for (const kind of ['files', 'pictures'])
    assert.deepEqual(await readFile(join(data, 'unbc', 'removed', kind, 'one')), img)
  await call('/api/session', 'DELETE', null, m)
  assert.equal((await call('/api/session', 'GET', null, m)).body.role, 'viewer')
  keys.editor = hash('rotation')
  assert.equal((await call('/api/session', 'GET', null, e)).body.role, 'viewer')
})
