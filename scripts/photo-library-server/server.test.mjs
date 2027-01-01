/* global fetch */
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { photoLibraryServer } from './server.mjs'

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
let folder, data, server, site, base
const listen = (one) => new Promise((resolve) => one.listen(0, '127.0.0.1', () => resolve(one.address().port)))
const close = (one) =>
  new Promise((resolve) => {
    one.closeAllConnections()
    one.close(resolve)
  })
const asked = []
beforeEach(async () => {
  asked.length = 0
  folder = await mkdtemp(path.join(tmpdir(), 'photo-library-'))
  data = path.join(folder, 'data')
  site = http.createServer((request, response) => {
    asked.push({ url: request.url, headers: request.headers })
    if (request.url === '/') return response.end('<!doctype html><html><head><title>PGMaps</title></head></html>')
    response.writeHead(request.url.startsWith('/data/') ? 206 : 404, { 'content-range': 'bytes 0-1/9' })
    response.end('ab')
  })
  server = photoLibraryServer({ data, upstream: `http://127.0.0.1:${await listen(site)}` })
  base = `http://127.0.0.1:${await listen(server)}`
})
afterEach(async () => {
  await Promise.all([close(server), close(site)])
  await rm(folder, { recursive: true, force: true })
})
const post = (body, headers = {}) =>
  fetch(`${base}/photo-library/unbc/records`, { method: 'POST', body: JSON.stringify(body), headers })
const records = async (at = base) => (await fetch(`${at}/photo-library/unbc/records`)).json()

it('makes a project when its first photo is added, and reads it back after a restart', async () => {
  expect(await records()).toEqual({ revision: 0, photos: [], things: [] })
  expect(await readdir(folder)).toEqual([])
  await post({ photos: [{ id: 'a', name: 'a.heic' }], things: [{ id: 'north steps' }] })
  await fetch(`${base}/photo-library/unbc/files/a`, { method: 'PUT', body: JPEG })
  const list = await (await fetch(`${base}/photo-library/`)).json()
  expect(list.projects).toEqual([{ name: 'unbc', photos: 1 }])
  expect(list.page).toBe('public')
  const again = photoLibraryServer({ data })
  const at = `http://127.0.0.1:${await listen(again)}`
  expect(await records(at)).toEqual({
    revision: 1,
    photos: [{ id: 'a', name: 'a.heic' }],
    things: [{ id: 'north steps' }],
  })
  const file = await fetch(`${at}/photo-library/unbc/files/a`)
  expect(file.headers.get('content-type')).toBe('image/jpeg')
  expect(Buffer.from(await file.arrayBuffer())).toEqual(JPEG)
  await close(again)
})

it('keeps the later of two changes to a photo, and every other photo', async () => {
  await post({ photos: [{ id: 'a', changed: '2026-12-02' }, { id: 'b' }] })
  const answer = await (await post({ photos: [{ id: 'a', changed: '2026-12-01', title: 'old' }] })).json()
  expect(answer.kept.photos).toEqual([{ id: 'a', changed: '2026-12-02' }])
  await Promise.all(['c', 'd', 'e'].map((id) => post({ photos: [{ id }] })))
  await post({ gone: { photos: ['b'] } })
  expect((await records()).photos.map(({ id }) => id).sort()).toEqual(['a', 'c', 'd', 'e'])
})

it('keeps what two devices say of a photo at the same time, whichever is later', async () => {
  const say = (id, at, more) => ({ id, by: 'person', text: id, at, ...more })
  const fix = (state, ...comments) => ({ state, about: 'model', asked: '1', comments })
  await post({ photos: [{ id: 'a', changed: '1', fix: fix('open', say('q', '1')) }] })
  await post({ photos: [{ id: 'a', changed: '2', fix: fix('look', say('q', '1'), say('agent', '2', { by: 'agent' })) }] }) // prettier-ignore
  // A page that was open all the while, and has not seen the answer.
  const late = { id: 'a', changed: '3', title: 'x', fix: fix('open', say('q', '1', { text: 'better', edited: '3' }), say('more', '3')) } // prettier-ignore
  const { kept } = await (await post({ photos: [late] })).json()
  const [is] = (await records()).photos
  expect(is).toMatchObject({ title: 'x', fix: { state: 'open' } })
  expect(is.fix.comments.map(({ text }) => text)).toEqual(['better', 'agent', 'more'])
  expect(kept.photos).toEqual([is])
  // One whose record is older is heard too, and one that was taken away stays away.
  await post({ photos: [{ id: 'a', changed: '2', fix: fix('look', say('early', '2')) }] })
  await post({
    photos: [{ ...is, changed: '4', fix: fix('open', say('q', '1', { text: '', gone: true, edited: '4' })) }],
  })
  await post({ photos: [{ ...late, changed: '5' }] })
  const after = (await records()).photos[0].fix.comments
  expect(after.map(({ id, gone }) => (gone ? `no ${id}` : id))).toEqual(['no q', 'agent', 'early', 'more'])
  // Without the correction nothing of it is left.
  await post({ photos: [{ id: 'a', changed: '6' }] })
  expect((await records()).photos[0].fix).toBeUndefined()
})

it('tells a page in a word that nothing changed', async () => {
  await post({ photos: [{ id: 'a' }] })
  const ask = async (after) => (await fetch(`${base}/photo-library/unbc/records?after=${after}`)).json()
  expect(await ask(1)).toEqual({ revision: 1 })
  expect((await ask(0)).photos).toHaveLength(1)
})

it('never writes over records that it cannot read', async () => {
  await mkdir(path.join(data, 'unbc'), { recursive: true })
  await writeFile(path.join(data, 'unbc', 'records.json'), '{"photos":[')
  expect((await post({ photos: [{ id: 'a' }] })).status).toBe(500)
  expect(await readFile(path.join(data, 'unbc', 'records.json'), 'utf8')).toBe('{"photos":[')
})

it('puts a removed photo aside', async () => {
  const at = `${base}/photo-library/unbc/files/a`
  await fetch(at, { method: 'PUT', body: JPEG })
  expect((await fetch(at, { method: 'DELETE' })).status).toBe(200)
  expect((await fetch(at)).status).toBe(404)
  expect(await readdir(path.join(data, 'unbc', 'removed', 'files'))).toEqual(['a'])
})

it('refuses other sites’ pages, other kinds of file and other folders', async () => {
  expect((await post({ photos: [] }, { origin: 'https://example.org' })).status).toBe(403)
  expect((await post({ photos: [] }, { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
  expect((await post({ photos: [] }, { origin: base })).status).toBe(200)
  const put = (at, body) => fetch(`${base}/photo-library/${at}`, { method: 'PUT', body })
  expect((await put('unbc/files/a', '<script>')).status).toBe(415)
  expect((await put('unbc/files/..%2f..%2fa', JPEG)).status).toBe(404)
  expect((await put('unbc/other/a', JPEG)).status).toBe(404)
  expect((await put('UNBC!/files/a', JPEG)).status).toBe(404)
})

it('serves the public site, names itself in its pages, and asks it for nothing of the photos', async () => {
  const page = await fetch(`${base}/dev/indoor-maps?view=photos`, { headers: { accept: 'text/html' } })
  expect(await page.text()).toContain('<meta name="pgmaps-photo-library" content="/photo-library/" />')
  const part = await fetch(`${base}/data/a.pmtiles?x=1`, { headers: { range: 'bytes=0-1', cookie: 'secret=1' } })
  expect(part.status).toBe(206)
  expect(asked.at(-1).url).toBe('/data/a.pmtiles?x=1')
  expect(asked.at(-1).headers).toMatchObject({ range: 'bytes=0-1' })
  expect(asked.at(-1).headers.cookie).toBeUndefined()
  const count = asked.length
  await fetch(`${base}/photo-library/unbc/files/missing`)
  await fetch(`${base}/photo-library/unbc/nothing`)
  expect(asked.length).toBe(count)
})

it('lets the PGMaps page join from the public site or one’s own computer, and no other site even look', async () => {
  const from = (origin, method = 'GET') => fetch(`${base}/photo-library/unbc/records`, { method, headers: { origin } })
  const publicSite = `http://127.0.0.1:${site.address().port}`
  for (const origin of [publicSite, 'http://localhost:5173', base]) {
    const answer = await from(origin)
    expect(answer.status, origin).toBe(200)
    expect(answer.headers.get('access-control-allow-origin')).toBe(origin)
    const first = await from(origin, 'OPTIONS')
    expect(first.status).toBe(204)
    expect(first.headers.get('access-control-allow-methods')).toContain('PUT')
  }
  for (const origin of ['https://example.org', 'http://example.org:5173', 'null'])
    for (const method of ['GET', 'OPTIONS']) {
      const answer = await from(origin, method)
      expect(answer.status, origin).toBe(403)
      expect(answer.headers.get('access-control-allow-origin')).toBeNull()
    }
})

it('serves the 3D views kept beside the photos, and only them', async () => {
  const view = path.join(data, 'unbc', 'views', 'walk')
  await mkdir(path.join(view, 'parts'), { recursive: true })
  await writeFile(path.join(view, 'view.json'), '{"title":"The walk","page":"Walk.html"}')
  await writeFile(path.join(view, 'Walk.html'), '<p>walk')
  await writeFile(path.join(view, 'parts', 'a.js'), 'part()')
  const at = `${base}/photo-library/unbc/views/`
  expect(await (await fetch(at)).json()).toEqual({ views: [{ title: 'The walk', path: 'walk/Walk.html' }] })
  // Opened by a link on the public site.
  const link = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' }
  // `fetch` puts a mode of its own, so this one is asked for as a browser would.
  const opened = await new Promise((resolve) => http.get(`${at}walk/Walk.html`, { headers: link }, resolve))
  opened.resume()
  expect(opened.statusCode).toBe(200)
  expect(opened.headers['content-type']).toContain('text/html')
  // A splat is drawn by WebAssembly. Text is still not made into code.
  expect(opened.headers['content-security-policy']).toContain("'wasm-unsafe-eval'")
  expect(opened.headers['content-security-policy']).not.toContain("'unsafe-eval'")
  expect(await (await fetch(`${at}walk/parts/a.js`)).text()).toBe('part()')
  for (const no of ['walk/..%2f..%2frecords.json', 'walk/none.js', 'walk', '..%2f..%2frecords.json'])
    expect((await fetch(at + no)).status, no).toBe(404)
  expect((await fetch(`${at}walk/a.js`, { method: 'PUT', body: JPEG })).status).toBe(404)
})

it('uses a build of the page kept beside it before the public one', async () => {
  const own = path.join(folder, 'site')
  await mkdir(path.join(own, 'assets'), { recursive: true })
  await writeFile(path.join(own, 'index.html'), '<html><head></head>own</html>')
  await writeFile(path.join(own, 'assets', 'a.js'), 'own()')
  await writeFile(path.join(own, 'assets', 'a.bin'), 'own bytes')
  await writeFile(path.join(own, 'build.json'), '{"commit":"abc"}')
  const second = photoLibraryServer({ data, site: own, upstream: `http://127.0.0.1:${site.address().port}` })
  const at = `http://127.0.0.1:${await listen(second)}`
  expect(await (await fetch(`${at}/dev/indoor-maps`, { headers: { accept: 'text/html' } })).text()).toContain('own')
  expect(await (await fetch(`${at}/assets/a.js`)).text()).toBe('own()')
  expect(await (await fetch(`${at}/assets/a.bin`)).text()).toBe('own bytes')
  expect((await (await fetch(`${at}/photo-library/`)).json()).page).toEqual({ commit: 'abc' })
  expect((await fetch(`${at}/data/b`)).status).toBe(206)
  await close(second)
})

it('starts from a link to its file, as a cluster mounts it', async () => {
  const link = path.join(folder, 'server.mjs')
  await symlink(path.resolve('scripts/photo-library-server/server.mjs'), link)
  const run = spawn(process.execPath, [link], { env: { ...process.env, PORT: '0', DATA_DIR: data } })
  const said = await new Promise((resolve) => {
    run.stdout.once('data', (text) => resolve(String(text)))
    run.once('exit', () => resolve('it ended'))
  })
  run.kill()
  expect(said).toContain('Photo library on port')
})

it('lets a page choose from an Immich with its own key, and passes on nothing else', async () => {
  const id = '11111111-2222-3333-4444-555555555555'
  const there = []
  const theirs = http.createServer(async (request, response) => {
    const parts = []
    for await (const part of request) parts.push(part)
    there.push({
      to: request.url,
      method: request.method,
      key: request.headers['x-api-key'],
      body: String(Buffer.concat(parts)),
    })
    if (request.headers['x-api-key'] !== 'a-key-that-is-long-enough') return response.writeHead(401).end()
    if (request.url.includes('/assets/')) return response.writeHead(200, { 'content-type': 'image/webp' }).end('small')
    const item = {
      ...{ id, originalFileName: 'a.heic', originalPath: '/secret/a.heic', localDateTime: '2025-01-01T00:00:00Z' },
      ...{ width: 4, height: 3, visibility: 'timeline', people: [{ name: 'Somebody' }] },
      exifInfo: { latitude: 53.9, longitude: -122.8, model: 'Phone', fileSizeInByte: 9 },
    }
    const items = [item, { ...item, id: 'locked', visibility: 'locked' }]
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ assets: { items, nextPage: '2' } }))
  })
  const immich = `http://127.0.0.1:${await listen(theirs)}/api`
  await mkdir(data, { recursive: true })
  await writeFile(path.join(data, 'immich-notes.json'), '[{"id":"n"}]')
  const second = photoLibraryServer({ data, upstream: `http://127.0.0.1:${site.address().port}`, immich })
  const at = `http://127.0.0.1:${await listen(second)}/photo-library/-/immich`
  const headers = { 'x-immich-key': 'a-key-that-is-long-enough' }
  const get = (to, more = {}) => fetch(`${at}/${to}`, { headers, ...more })

  expect(await (await fetch(at)).json()).toEqual({ service: 'immich' })
  const { photos, next } = await (await get('photos?page=1')).json()
  expect(next).toBe(2)
  // Who is in it and where its file lies stay there, and so do photos that were put away.
  expect(photos).toEqual([
    {
      id,
      name: 'a.heic',
      time: '2025-01-01T00:00:00Z',
      width: 4,
      height: 3,
      size: 9,
      camera: 'Phone',
      lat: 53.9,
      lng: -122.8,
    },
  ])
  expect((await (await get('search?words=stairs')).json()).ids).toContain(id)
  expect(JSON.parse(there.at(-1).body)).toMatchObject({ query: 'stairs' })
  expect(await (await get('notes')).json()).toEqual([{ id: 'n' }])
  const picture = await get(`photos/${id}/small`)
  expect([picture.headers.get('content-type'), await picture.text()]).toEqual(['image/webp', 'small'])
  expect(there.at(-1).to).toBe(`/api/assets/${id}/thumbnail?size=thumbnail`)

  const count = there.length
  for (const no of [
    `photos/${id}/exif`,
    `photos/${id}/toString`,
    'photos/..%2f..%2fusers/small',
    'users',
    `photos/${id}`,
  ])
    expect((await get(no)).status, no).toBe(404)
  for (const method of ['POST', 'PUT', 'DELETE']) expect((await get(`photos/${id}/small`, { method })).status).toBe(405)
  expect((await fetch(`${at}/photos`)).status).toBe(401)
  expect((await get('photos', { headers: { ...headers, origin: 'https://example.org' } })).status).toBe(403)
  expect(there.length).toBe(count)
  for (const to of ['photos', 'notes', `photos/${id}/small`])
    expect((await fetch(`${at}/${to}`, { headers: { 'x-immich-key': 'another-key-of-that-length' } })).status).toBe(401)
  // Without one it is not there.
  expect((await fetch(`${base}/photo-library/-/immich`)).status).toBe(404)
  await close(second)
  await close(theirs)
})
