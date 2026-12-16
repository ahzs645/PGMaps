import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createAssetHandler, isAppUrl, safeSegments } from './assetHandler.ts'
import { parseRange } from './fileResponse.ts'

test('origin and decoded path validation', () => {
  assert.equal(isAppUrl('pgmaps://app/dev/forestry'), true)
  for (const url of [
    'https://app/',
    'pgmaps://evil/',
    'pgmaps://app:42/',
    'pgmaps://user@app/',
    'pgmaps://lidarbc-cache/a.tif',
  ])
    assert.equal(isAppUrl(url), false)
  for (const p of ['/../secret', '/%2e%2e/secret', '/a%5Cb', '/C:/secret', '/%00', '/.env'])
    assert.equal(safeSegments(p), null)
  assert.deepEqual(safeSegments('/data/a%20b.json'), ['data', 'a b.json'])
})

test('single byte ranges, including suffix and open end', () => {
  assert.deepEqual(parseRange('bytes=1-3', 10), { start: 1, end: 3 })
  assert.deepEqual(parseRange('bytes=8-', 10), { start: 8, end: 9 })
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 })
  assert.deepEqual(parseRange('bytes=0-999', 10), { start: 0, end: 9 })
  for (const h of ['bytes=10-', 'bytes=5-2', 'bytes=-0', 'bytes=0-1,3-4', 'bytes=-'])
    assert.equal(parseRange(h, 10), false)
})

test('static assets, navigation-only SPA fallback, HEAD, ranges and no external file access', async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), 'pgmaps-protocol-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = path.join(base, 'dist')
  await mkdir(path.join(root, 'assets'), { recursive: true })
  await writeFile(path.join(root, 'index.html'), '<main>PGMaps</main>')
  await writeFile(path.join(root, 'assets', 'data.pmtiles'), '0123456789')
  await writeFile(path.join(root, 'assets', 'x.wasm'), 'wasm')
  await writeFile(path.join(base, 'private.txt'), 'secret')
  const handler = await createAssetHandler(root)
  const get = (p: string, init?: RequestInit) => handler(new Request('pgmaps://app' + p, init))
  assert.equal(await (await get('/')).text(), '<main>PGMaps</main>')
  assert.equal(
    await (await get('/dev/forestry/road-design', { headers: { accept: 'text/html' } })).text(),
    '<main>PGMaps</main>',
  )
  assert.equal((await get('/missing', {})).status, 404)
  assert.equal((await get('/data/no-such-tile', { headers: { accept: 'text/html' } })).status, 404)
  assert.equal((await get('/assets/missing.js', { headers: { accept: 'text/html' } })).status, 404)
  assert.equal((await get('/assets/x.wasm')).headers.get('content-type'), 'application/wasm')
  assert.equal((await get('/assets/x.wasm', { method: 'HEAD' })).headers.get('content-length'), '4')
  assert.equal((await get('/assets/x.wasm', { method: 'POST' })).status, 405)
  const range = await get('/assets/data.pmtiles', { headers: { range: 'bytes=2-5' } })
  assert.equal(range.status, 206)
  assert.equal(range.headers.get('content-range'), 'bytes 2-5/10')
  assert.equal(await range.text(), '2345')
  assert.equal((await get('/assets/data.pmtiles', { headers: { range: 'bytes=99-' } })).status, 416)
  assert.equal((await get('/%2e%2e%2fprivate.txt')).status, 400)
  assert.equal((await handler(new Request('pgmaps://other/index.html'))).status, 403)
  // Symlinks are tested where the host permits creating them.
  try {
    await symlink(path.join(base, 'private.txt'), path.join(root, 'leak.txt'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EPERM') return
    throw error
  }
  assert.equal((await get('/leak.txt')).status, 404)
})
