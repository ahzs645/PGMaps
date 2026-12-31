import { describe, expect, it, vi } from 'vitest'
import {
  downloadNativeOffline,
  missingNativeOfflineBytes,
  nativeOfflineReader,
  offlineCollectionBytes,
  openPinnedNativeCatalog,
  pinNativeCatalog,
  type NativeStore,
} from './nativeOffline'
import { parseNativeManifest, readNativeWindow, type NativeBlockReader } from './nativeTrack'
const hex = async (b: Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), (v) => v.toString(16).padStart(2, '0')).join('')
async function fixture() {
  const n = 17000
  const data = new Uint8Array(n * 4)
  const view = new DataView(data.buffer)
  for (let i = 0; i < n; i++) view.setFloat32(4 * i, i / 4, true)
  const blocks = []
  for (let i = 0; i < data.length; i += 1024) blocks.push(await hex(data.slice(i, i + 1024)))
  const raw = {
    track_id: 'one',
    payload_sha256: await hex(data),
    positions: n,
    bytes: data.length,
    dtype: '<f4',
    raw_order: 'ascending_depth',
    recovery: 'Complete',
    unit: 'test',
    first_m: 0,
    step_m: 0.2,
    depth_reference: 'Synthetic',
    block_samples: 256,
    block_sha256: blocks,
  }
  const tracks = parseNativeManifest({
    format: 'pgmaps-native-depth-v1',
    tracks: [raw, { ...raw, track_id: 'duplicate', first_m: 12 }],
  })
  const catalog = { url: new URL('https://approved.example/v1/native-manifest.json'), tracks }
  const map = new Map<string, Uint8Array<ArrayBuffer>>()
  const store: NativeStore = {
    read: async (name) => map.get(name)?.slice() ?? null,
    write: async (name, bytes) => {
      map.set(name, bytes.slice())
    },
  }
  const reader = vi.fn<NativeBlockReader>(async (_t, _url, first, last) => data.slice(first * 1024, (last + 1) * 1024))
  return { data, catalog, map, store, reader }
}
describe('native offline verified store', () => {
  it('deduplicates, groups reads, verifies stored bytes, and reopens without a network adapter', async () => {
    const f = await fixture()
    const p = vi.fn()
    expect(offlineCollectionBytes(f.catalog.tracks)).toBe(f.data.length)
    expect(await missingNativeOfflineBytes(f.store, f.catalog.tracks)).toBe(f.data.length)
    await downloadNativeOffline(f.store, f.catalog, f.catalog.tracks, p, undefined, f.reader)
    expect(f.reader).toHaveBeenCalledTimes(2)
    expect(p).toHaveBeenLastCalledWith(68000, 68000)
    expect(await missingNativeOfflineBytes(f.store, f.catalog.tracks)).toBe(0)
    const reopened = await openPinnedNativeCatalog(f.store, f.catalog.url.href)
    const values = await readNativeWindow(
      reopened.tracks[1],
      reopened.url,
      16382,
      16386,
      undefined,
      nativeOfflineReader(f.store),
    )
    expect(values.map((v) => v.value)).toEqual([4095.5, 4095.75, 4096, 4096.25])
    await downloadNativeOffline(f.store, f.catalog, f.catalog.tracks, p, undefined, f.reader)
    expect(f.reader).toHaveBeenCalledTimes(2)
  })
  it('pauses without automatically retrying budget exhaustion and resumes only missing blocks', async () => {
    const f = await fixture()
    const controller = new AbortController()
    await expect(
      downloadNativeOffline(
        f.store,
        f.catalog,
        f.catalog.tracks,
        (d) => {
          if (d >= 65536) controller.abort()
        },
        controller.signal,
        f.reader,
      ),
    ).rejects.toThrow('paused')
    expect(f.reader).toHaveBeenCalledTimes(1)
    expect(await missingNativeOfflineBytes(f.store, f.catalog.tracks)).toBe(2464)
    const blocked = vi.fn<NativeBlockReader>(async () => {
      throw new Error('usage allowance')
    })
    await expect(
      downloadNativeOffline(f.store, f.catalog, f.catalog.tracks, () => {}, undefined, blocked),
    ).rejects.toThrow('usage allowance')
    expect(blocked).toHaveBeenCalledTimes(1)
    await downloadNativeOffline(f.store, f.catalog, f.catalog.tracks, () => {}, undefined, f.reader)
    expect(f.reader).toHaveBeenCalledTimes(2)
  })
  it('fails on corrupt offline blocks, revalidates on resume, and rejects changed immutable catalog', async () => {
    const f = await fixture()
    await downloadNativeOffline(f.store, f.catalog, f.catalog.tracks, () => {}, undefined, f.reader)
    const key = f.catalog.tracks[0].payload_sha256 + '-0.bin'
    f.map.get(key)![0] ^= 1
    await expect(
      readNativeWindow(f.catalog.tracks[0], f.catalog.url, 0, 1, undefined, nativeOfflineReader(f.store)),
    ).rejects.toThrow('corrupt')
    expect(await missingNativeOfflineBytes(f.store, f.catalog.tracks)).toBe(65536)
    await downloadNativeOffline(f.store, f.catalog, f.catalog.tracks, () => {}, undefined, f.reader)
    expect(f.reader).toHaveBeenCalledTimes(3)
    await expect(pinNativeCatalog(f.store, f.catalog.url, [{ ...f.catalog.tracks[0], first_m: 99 }])).rejects.toThrow(
      'different offline catalog',
    )
  })
  it('never writes unchecked responses and rejects arbitrary track selection', async () => {
    const f = await fixture()
    await expect(
      downloadNativeOffline(
        f.store,
        f.catalog,
        [{ ...f.catalog.tracks[0], track_id: 'unapproved' }],
        () => {},
        undefined,
        f.reader,
      ),
    ).rejects.toThrow('pinned catalog')
    const bad = vi.fn<NativeBlockReader>(async () => new Uint8Array(65536))
    await expect(downloadNativeOffline(f.store, f.catalog, f.catalog.tracks, () => {}, undefined, bad)).rejects.toThrow(
      'checksum',
    )
    expect([...f.map.keys()].every((k) => k.endsWith('catalog.json'))).toBe(true)
  })
})
