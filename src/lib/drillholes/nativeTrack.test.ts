import { afterEach, describe, expect, it, vi } from 'vitest'
import { nativeManifestUrl, parseNativeManifest, openNativeManifest, readNativeWindow } from './nativeTrack'
const hex = async (b: Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), (v) => v.toString(16).padStart(2, '0')).join('')
async function fixture() {
  const values = Array.from({ length: 600 }, (_, i) => (i === 10 ? -999 : i === 11 ? 99999 : i / 2))
  const bytes = new Uint8Array(values.length * 4)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < values.length; i++) view.setFloat32(4 * i, values[values.length - i - 1], true)
  const blocks = []
  for (let i = 0; i < bytes.length; i += 1024) blocks.push(await hex(bytes.slice(i, i + 1024)))
  const track = {
    track_id: 'Synthetic',
    payload_sha256: await hex(bytes),
    positions: 600,
    bytes: bytes.length,
    dtype: '<f4',
    raw_order: 'descending_depth',
    recovery: 'Complete',
    unit: 'test',
    first_m: 12,
    step_m: 0.25,
    depth_reference: 'Synthetic local origin; vertical datum not asserted',
    block_samples: 256,
    block_sha256: blocks,
  }
  const manifest = { format: 'pgmaps-native-depth-v1', tracks: [track] }
  const ranges: string[] = []
  const fetcher = vi.fn(async (url: URL, init: RequestInit) => {
    expect(init.credentials).toBe('omit')
    expect(init.redirect).toBe('error')
    if (url.pathname.endsWith('native-manifest.json'))
      return new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/json' } })
    expect(url.pathname).toBe('/v1/payloads/' + track.payload_sha256 + '.f32')
    const range = (init.headers as Record<string, string>).Range
    ranges.push(range)
    const [a, b] = range.slice(6).split('-').map(Number)
    return new Response(bytes.slice(a, b + 1), {
      status: 206,
      headers: { 'Content-Range': `bytes ${a}-${b}/${bytes.length}` },
    })
  })
  vi.stubGlobal('fetch', fetcher)
  return { manifest, track, fetcher, ranges }
}
afterEach(() => vi.unstubAllGlobals())
describe('native depth track preview', () => {
  it('defers payload reads until selection, verifies ranges, reverses order and preserves flags', async () => {
    const f = await fixture()
    const catalog = await openNativeManifest('https://example.test/v1/native-manifest.json')
    expect(f.fetcher).toHaveBeenCalledTimes(1)
    const values = await readNativeWindow(catalog.tracks[0], catalog.url, 0, 256)
    expect(f.ranges).toEqual(['bytes=1024-2047', 'bytes=2048-2399'])
    expect(values[0]).toEqual({ index: 0, depth: 12, value: 0, flag: 'recorded' })
    expect(values[10].flag).toBe('source_missing')
    expect(values[10].value).toBeNull()
    expect(values[11].value).toBe(99999)
    expect(values[11].flag).toBe('review_99999')
    expect(values[255].index).toBe(255)
  })
  it('rejects unqualified direction, duplicate IDs and unsafe URLs', async () => {
    const f = await fixture()
    expect(() => parseNativeManifest({ ...f.manifest, tracks: [{ ...f.track, raw_order: 'ambiguous' }] })).toThrow()
    expect(() => parseNativeManifest({ ...f.manifest, tracks: [f.track, f.track] })).toThrow()
    for (const url of [
      'https://a.test/native-manifest.json?token=x',
      'http://a.test/native-manifest.json',
      'https://a.test/else.json',
    ])
      expect(() => nativeManifestUrl(url)).toThrow()
  })
  it('rejects ignored ranges and corrupt range data', async () => {
    const f = await fixture()
    const c = await openNativeManifest('https://example.test/v1/native-manifest.json')
    f.fetcher.mockImplementationOnce(async () => new Response(new Uint8Array(1024)))
    await expect(readNativeWindow(c.tracks[0], c.url, 0, 256)).rejects.toThrow('partial range')
    f.fetcher.mockImplementationOnce(
      async () =>
        new Response(new Uint8Array(1024), { status: 206, headers: { 'Content-Range': 'bytes 1024-2047/2400' } }),
    )
    await expect(readNativeWindow(c.tracks[0], c.url, 0, 256)).rejects.toThrow('checksum')
  })
  it('rejects windows outside the source and a gated budget', async () => {
    const f = await fixture()
    const c = await openNativeManifest('https://example.test/v1/native-manifest.json')
    await expect(readNativeWindow(c.tracks[0], c.url, 0, 601)).rejects.toThrow('depth window')
    f.fetcher.mockImplementationOnce(async () => new Response('', { status: 429 }))
    await expect(readNativeWindow(c.tracks[0], c.url, 0, 1)).rejects.toThrow('usage allowance')
  })
})
