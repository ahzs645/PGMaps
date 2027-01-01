import { afterEach, describe, expect, it, vi } from 'vitest'
import { catalogUrl, openStreamCatalog, parseManifest, type Collar } from './streamedCatalog'

const sha = 'a'.repeat(64)
const marker: Collar = [1, 123, -122, 54, 100, 1, 1, 1, 42]
const marker2: Collar = [257, 124, -123, 55, null, null, 0, 1, 43]
const encoder = new TextEncoder()
async function file(value: unknown) {
  const bytes = encoder.encode(JSON.stringify(value))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return {
    body: JSON.stringify(value),
    receipt: { bytes: bytes.byteLength, sha256: Array.from(hash, (v) => v.toString(16).padStart(2, '0')).join('') },
  }
}
async function fixture() {
  const markers = await file([marker, marker2])
  const shard = await file({
    1: { c: marker, a: [[0, 1, null, 2, null, null, 0, null, 99]], g: [[0, 1, 2, 'rock', 7]] },
    257: { c: marker2, a: [], g: [[0, 2, 1, 'unit', 8]] },
  })
  const manifest = {
    format: 'pgmaps-drillhole-stream-v1',
    release_id: sha,
    marker_count: 2,
    source_table_ids: { bc_collars: sha, bc_assays: sha, bc_logs: sha },
    markers: markers.receipt,
    shards: { '001': shard.receipt },
  }
  const urls: string[] = []
  const fetcher = vi.fn(async (url: URL, init: RequestInit) => {
    expect(init.credentials).toBe('omit')
    expect(init.redirect).toBe('error')
    urls.push(url.pathname)
    const body = url.pathname.endsWith('/manifest.json')
      ? JSON.stringify(manifest)
      : url.pathname.endsWith('/markers.json')
        ? markers.body
        : shard.body
    return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetcher)
  return { manifest, markers, shard, urls, fetcher }
}
afterEach(() => vi.unstubAllGlobals())

describe('opt-in immutable static drillhole catalog', () => {
  it('loads only manifest + marker file until selection, then reuses a bounded shard', async () => {
    const f = await fixture()
    const catalog = await openStreamCatalog('https://data.example/v1/manifest.json', 'https://pgmaps.example')
    expect(catalog.collars).toEqual([marker, marker2])
    expect(f.urls).toEqual(['/v1/manifest.json', '/v1/markers.json'])
    const detail = await catalog.select(1)
    expect(detail.a[0][2]).toBeNull()
    expect(detail.a[0][6]).toBe(0)
    expect(detail.a[0][8]).toBe(99)
    expect((await catalog.select(257)).g[0][4]).toBe(8)
    expect(f.urls).toEqual(['/v1/manifest.json', '/v1/markers.json', '/v1/shards/001.json'])
    await expect(catalog.select(999)).rejects.toThrow('Unknown collar')
    expect(f.urls).toHaveLength(3)
  })
  it('rejects unsafe host URLs and malformed manifests', async () => {
    for (const url of [
      'http://bad.test/v1/manifest.json',
      'https://user:pass@bad.test/manifest.json',
      'https://data.example/manifest.json?key=secret',
      'https://data.example/else.json',
    ])
      expect(() => catalogUrl(url, 'https://pgmaps.example')).toThrow()
    const f = await fixture()
    expect(() => parseManifest({ ...f.manifest, shards: { '999': f.shard.receipt } })).toThrow()
  })
  it('rejects corrupted marker files even when JSON is valid', async () => {
    const f = await fixture()
    const corrupted = f.markers.body.replace('-122', '-121')
    f.fetcher
      .mockImplementationOnce(
        async () => new Response(JSON.stringify(f.manifest), { headers: { 'content-type': 'application/json' } }),
      )
      .mockImplementationOnce(async () => new Response(corrupted, { headers: { 'content-type': 'application/json' } }))
    await expect(openStreamCatalog('https://data.example/v1/manifest.json', 'https://pgmaps.example')).rejects.toThrow(
      'checksum',
    )
  })
  it('surfaces rate-limit cutoff rather than replacing cached content', async () => {
    const f = await fixture()
    const c = await openStreamCatalog('https://data.example/v1/manifest.json', 'https://pgmaps.example')
    f.fetcher.mockImplementationOnce(async () => new Response('{}', { status: 429 }))
    await expect(c.select(1)).rejects.toThrow('usage allowance')
    expect(c.collars).toEqual([marker, marker2])
    expect((await c.select(1)).c).toEqual(marker)
    f.fetcher.mockImplementationOnce(async () => new Response('{}', { status: 429 }))
    expect((await c.select(257)).c).toEqual(marker2)
  })
  it('rejects whole HTML fallback disguised as a missing data resource', async () => {
    const f = await fixture()
    const c = await openStreamCatalog('https://data.example/v1/manifest.json', 'https://pgmaps.example')
    f.fetcher.mockImplementationOnce(
      async () => new Response('<html>not found</html>', { headers: { 'content-type': 'text/html' } }),
    )
    await expect(c.select(1)).rejects.toThrow('did not return JSON')
  })
})
