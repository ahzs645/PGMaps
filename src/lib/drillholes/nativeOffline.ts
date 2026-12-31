import {
  fetchNativeBlocks,
  nativeManifestUrl,
  parseNativeManifest,
  verifyNativeBlocks,
  type NativeBlockReader,
  type NativeTrack,
} from './nativeTrack'

const GROUP = 64 // 64 KiB with the v1 256-sample blocks
const MAX_RELEASE_BYTES = 2_000_000_000
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
export type NativeStore = {
  read(name: string): Promise<Uint8Array<ArrayBuffer> | null>
  write(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<void>
}
const hash = async (bytes: Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  )
const validName = /^[a-f0-9]{64}-(?:catalog\.json|[0-9]+\.bin)$/
export async function openNativeDiskStore(): Promise<NativeStore> {
  if (!navigator.storage?.getDirectory) throw new Error('Offline disk storage is unavailable in this browser.')
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('pgmaps-native-v1', { create: true })
  return {
    async read(name) {
      if (!validName.test(name)) throw new Error('Invalid offline storage key.')
      try {
        const file = await (await root.getFileHandle(name)).getFile()
        if (file.size > 2 * 1024 * 1024) throw new Error('Offline file exceeds the permitted size.')
        return new Uint8Array(await file.arrayBuffer())
      } catch (e) {
        if (e instanceof DOMException && e.name === 'NotFoundError') return null
        throw e
      }
    },
    async write(name, bytes) {
      if (!validName.test(name) || bytes.length > 2 * 1024 * 1024) throw new Error('Invalid offline storage write.')
      const dest = await root.getFileHandle(name, { create: true })
      const output = await dest.createWritable()
      try {
        await output.write(bytes)
        await output.close()
      } catch (e) {
        await output.abort().catch(() => {})
        throw e
      }
    },
  }
}
function uniqueTracks(tracks: NativeTrack[]) {
  const unique = new Map<string, NativeTrack>()
  for (const track of tracks) {
    const current = unique.get(track.payload_sha256)
    if (current && (current.bytes !== track.bytes || current.block_sha256.join(',') !== track.block_sha256.join(',')))
      throw new Error('Conflicting content-addressed payload metadata.')
    unique.set(track.payload_sha256, track)
  }
  const bytes = [...unique.values()].reduce((n, t) => n + t.bytes, 0)
  if (bytes > MAX_RELEASE_BYTES) throw new Error('Native collection exceeds the protected serving size.')
  return { tracks: [...unique.values()], bytes }
}
export function offlineCollectionBytes(tracks: NativeTrack[]) {
  return uniqueTracks(tracks).bytes
}
const groupName = (track: NativeTrack, group: number) => `${track.payload_sha256}-${group}.bin`
const bounds = (track: NativeTrack, group: number) =>
  [group * GROUP, Math.min((group + 1) * GROUP - 1, track.block_sha256.length - 1)] as const
async function checkedGroup(store: NativeStore, track: NativeTrack, group: number) {
  const data = await store.read(groupName(track, group))
  if (!data) return null
  try {
    await verifyNativeBlocks(track, ...bounds(track, group), data)
    return data
  } catch {
    return null
  }
}
const stop = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException('Download paused', 'AbortError')
}
const sourceKey = async (url: URL) => `${await hash(encoder.encode(nativeManifestUrl(url.href).href))}-catalog.json`
export async function pinNativeCatalog(store: NativeStore, manifest: URL, tracks: NativeTrack[]) {
  // Save a frozen, validated descriptor locally. It cannot add network destinations.
  const verified = parseNativeManifest({ format: 'pgmaps-native-depth-v1', tracks })
  uniqueTracks(verified)
  const body = encoder.encode(JSON.stringify({ format: 'pgmaps-native-depth-v1', tracks: verified }))
  if (body.length > 2 * 1024 * 1024) throw new Error('Offline catalog is too large.')
  const url = nativeManifestUrl(manifest.href)
  const key = await sourceKey(url)
  const existing = await store.read(key)
  if (existing && (await hash(existing)) !== (await hash(body)))
    throw new Error('This URL already has a different offline catalog. Use an immutable version URL.')
  await store.write(key, body)
}
export async function openPinnedNativeCatalog(store: NativeStore, input: string) {
  const url = nativeManifestUrl(input)
  const bytes = await store.read(await sourceKey(url))
  if (!bytes) throw new Error('No offline catalog for this URL. Open and save it online first.')
  return { url, tracks: parseNativeManifest(JSON.parse(decoder.decode(bytes))) }
}
export async function downloadNativeOffline(
  store: NativeStore,
  catalog: { url: URL; tracks: NativeTrack[] },
  selected: NativeTrack[],
  progress: (done: number, total: number) => void,
  signal?: AbortSignal,
  reader: NativeBlockReader = (track, url, first, last, signal) =>
    fetchNativeBlocks(track, url, first, last, signal, true),
) {
  const saved = await openPinnedNativeCatalog(store, catalog.url.href).catch(() => null)
  if (!saved) await pinNativeCatalog(store, catalog.url, catalog.tracks)
  else if (JSON.stringify(saved.tracks) !== JSON.stringify(catalog.tracks))
    throw new Error('Offline catalog does not match the pinned version.')
  const { tracks, bytes } = uniqueTracks(selected)
  if (!selected.length || selected.some((t) => !catalog.tracks.some((c) => JSON.stringify(c) === JSON.stringify(t))))
    throw new Error('Only tracks in the pinned catalog can be downloaded.')
  let done = 0
  progress(0, bytes)
  for (const track of tracks) {
    for (let group = 0; group < Math.ceil(track.block_sha256.length / GROUP); group++) {
      stop(signal)
      let data = await checkedGroup(store, track, group)
      if (!data) {
        const [first, last] = bounds(track, group)
        data = await reader(track, catalog.url, first, last, signal)
        await verifyNativeBlocks(track, first, last, data)
        // If cancellation occurred after a valid transfer, preserve it to prevent repeat charges.
        await store.write(groupName(track, group), data)
      }
      done += data.length
      progress(done, bytes)
      stop(signal)
    }
  }
}
export function nativeOfflineReader(store: NativeStore): NativeBlockReader {
  return async (track, _url, first, last, signal) => {
    stop(signal)
    if (
      first < 0 ||
      last < first ||
      last >= track.block_sha256.length ||
      Math.floor(first / GROUP) !== Math.floor(last / GROUP)
    )
      throw new Error('Invalid offline range.')
    const group = Math.floor(first / GROUP)
    const data = await checkedGroup(store, track, group)
    if (!data) throw new Error('This native range is not downloaded or is corrupt. Reconnect to resume.')
    const offset = (first - group * GROUP) * 1024
    const result = data.slice(offset, Math.min(data.length, (last - group * GROUP + 1) * 1024))
    await verifyNativeBlocks(track, first, last, result)
    return result
  }
}
export async function missingNativeOfflineBytes(store: NativeStore, selected: NativeTrack[], signal?: AbortSignal) {
  const { tracks } = uniqueTracks(selected)
  let missing = 0
  for (const track of tracks) {
    for (let group = 0; group < Math.ceil(track.block_sha256.length / GROUP); group++) {
      stop(signal)
      if (!(await checkedGroup(store, track, group))) {
        const [first, last] = bounds(track, group)
        missing += Math.min(track.bytes, (last + 1) * 1024) - first * 1024
      }
    }
  }
  return missing
}
export async function checkNativeOfflineSpace(additionalBytes: number) {
  if (!navigator.storage?.estimate) throw new Error('Browser storage availability cannot be verified.')
  const { quota, usage } = await navigator.storage.estimate()
  if (quota === undefined || usage === undefined || quota - usage < additionalBytes + 16 * 1024 * 1024)
    throw new Error('Not enough verified local storage for this selection.')
  return navigator.storage.persist ? navigator.storage.persist().catch(() => false) : false
}
