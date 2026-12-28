import { digest, CryptoDigestAlgorithm, randomUUID } from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import { fetch } from 'expo/fetch'
import { strFromU8 } from 'fflate'
import { withBase } from '../maps/source'
import {
  ELEVATION,
  hillBytes,
  HILL_FILES,
  hills,
  readHillFiles,
  readHillIndex,
  transferHill,
  verifyBytes,
  type HillFiles,
  type SkiFile,
  type SkiId,
} from './catalogue'

/**
 * A ski hill's files. Opened online, a hill is read from the website and kept only in the system's cache, which iOS may
 * empty. "Save for offline" copies the whole hill into the app's documents, and that copy is then the one that opens.
 */
const saved = () => new Directory(Paths.document, 'ski-hills')
const cache = () => new Directory(Paths.cache, 'ski-hills')
/** Written last into a copy: a folder without it is unfinished, or a ride saved by Field 1.3 or earlier. */
const LIST = 'hill.list.json'
/** `ride/hill.json` and `map.json` share one folder on the phone. */
const flat = (name: string) => name.replace('/', '-')

async function sha256(data: Uint8Array) {
  const hash = await digest(CryptoDigestAlgorithm.SHA256, data.slice())
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}

const holds = (dir: Directory, name: string, file: SkiFile) => {
  const local = new File(dir, name)
  return local.exists && local.size === file.bytes
}

/** A copy's folder names its version, as MapLibre keeps tiles by address: two versions never share one. */
const copies = (id: SkiId) =>
  saved().exists
    ? saved()
        .list()
        .filter((e): e is Directory => e instanceof Directory && new RegExp(`^${id}-[0-9a-f]{12}$`).test(e.name))
    : []

function savedCopy(id: SkiId): { dir: Directory; hill: HillFiles } | undefined {
  for (const dir of copies(id))
    try {
      const list = new File(dir, LIST)
      if (!list.exists) continue
      const hill = readHillFiles(JSON.parse(list.textSync()))
      if (Object.entries(hill.files).every(([name, file]) => holds(dir, flat(name), file))) return { dir, hill }
    } catch {
      // A copy that no longer reads is offered again as a download.
    }
}

export function savedHills() {
  if (!saved().exists) return []
  return hills.flatMap(({ id, name }) => {
    const copy = savedCopy(id)
    return copy ? [{ id, name, bytes: hillBytes(copy.hill), version: copy.hill.version }] : []
  })
}

export function removeHill(id: SkiId) {
  for (const dir of copies(id)) dir.delete()
}

/** Field 1.3 and earlier saved the ride alone, in `<hill>-<revision>`. Those files open nothing now. */
export function removeOldRides() {
  if (!saved().exists) return
  for (const entry of saved().list())
    if (entry instanceof Directory && hills.some(({ id }) => new RegExp('^' + id + '-[0-9a-f]{40}$').test(entry.name)))
      entry.delete()
}

async function download(path: string, signal: AbortSignal, received?: (bytes: number) => void) {
  let response: Response
  try {
    response = await fetch(withBase(HILL_FILES + path), { signal })
  } catch (error) {
    if (signal.aborted) throw error
    // The system's own wording for no connection means nothing to a reader.
    throw Error('Could not reach the PGMaps website.', { cause: error })
  }
  if (!response.ok) throw Error('Could not load hill data (' + response.status + ').')
  const reader = received && response.body?.getReader()
  if (!reader) return new Uint8Array(await response.arrayBuffer())
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
    received(size)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.length
  }
  return bytes
}

/** The site's list of files. Without a connection the last one read still opens what the cache kept. */
async function publishedHill(id: SkiId, signal: AbortSignal, { fresh = false } = {}) {
  const last = new File(cache(), 'index.json')
  let bytes: Uint8Array
  try {
    // A new address each time: a list from before a site update names files that are gone.
    bytes = await download('index.json?at=' + Date.now(), signal)
  } catch (error) {
    if (signal.aborted || fresh || !last.exists) throw error
    return readHillIndex(JSON.parse(await last.text()), id)
  }
  const text = strFromU8(bytes)
  const index = JSON.parse(text)
  const hill = readHillIndex(index, id)
  cache().create({ idempotent: true, intermediates: true })
  forgetReplaced(index.hills)
  last.write(text)
  return hill
}

/** The version the site publishes now, to tell a saved copy that is out of date. Needs a connection. */
export const publishedVersion = async (id: SkiId, signal: AbortSignal) =>
  (await publishedHill(id, signal, { fresh: true })).version

/** Cached files are named by content, so what no hill lists any more belongs to an older version. */
function forgetReplaced(published: Record<string, HillFiles>) {
  const current = new Set(Object.values(published).flatMap(({ files }) => Object.entries(files).map(cacheName)))
  for (const entry of cache().list())
    if (entry instanceof File && /^[0-9a-f]{64}-/.test(entry.name) && !current.has(entry.name)) entry.delete()
}
const cacheName = ([name, file]: [string, SkiFile]) => file.sha256 + '-' + flat(name)

export type OpenHillFiles = {
  id: SkiId
  hill: HillFiles
  /** Opened from the copy saved for offline use. */
  offline: boolean
  /** The hill's own ground, only in a saved copy; a hill opened online streams the website's terrain. */
  elevation?: string
  /** A file on the phone, for what reads one itself. */
  uri(name: string): Promise<string>
  bytes(name: string, signal?: AbortSignal): Promise<Uint8Array>
}

/**
 * The saved copy, else the website's files. Every file is checked before it is used. `life` ends when the hill closes,
 * and stops its downloads; one reader giving up never stops a file another reader waits for.
 */
export async function openHillFiles(id: SkiId, life: AbortSignal): Promise<OpenHillFiles> {
  const copy = savedCopy(id)
  const hill = copy?.hill ?? (await publishedHill(id, life))
  if (life.aborted) throw Error('Cancelled')
  const reading = new Map<string, Promise<File>>()
  const entry = (name: string) => {
    const file = Object.hasOwn(hill.files, name) ? hill.files[name] : undefined
    if (!file) throw Error('Unknown hill file.')
    return file
  }
  async function cached(name: string) {
    const file = entry(name)
    const local = new File(cache(), cacheName([name, file]))
    if (local.exists && local.size === file.bytes) return local
    const bytes = await download(file.path, life)
    await verifyBytes(name, file, bytes, sha256)
    if (life.aborted) throw Error('Cancelled')
    cache().create({ idempotent: true, intermediates: true })
    local.write(bytes)
    return local
  }
  async function local(name: string) {
    entry(name)
    if (copy) return new File(copy.dir, flat(name))
    let pending = reading.get(name)
    if (!pending) {
      pending = cached(name).finally(() => reading.delete(name))
      reading.set(name, pending)
    }
    return pending
  }
  return {
    id,
    hill,
    offline: !!copy,
    elevation: copy && new File(copy.dir, ELEVATION).uri,
    uri: async (name) => (await local(name)).uri,
    async bytes(name, signal) {
      if (signal?.aborted) throw Error('Cancelled')
      const file = await local(name)
      const bytes = await file.bytes()
      try {
        await verifyBytes(name, entry(name), bytes, sha256)
      } catch (error) {
        // A damaged cached file would fail every time. The next read fetches it again.
        if (!copy && file.exists) file.delete()
        throw error
      }
      if (signal?.aborted) throw Error('Cancelled')
      return bytes
    },
  }
}

/** Save a whole hill for use without a connection. An older copy stays until the new one is complete. */
export async function saveHill(id: SkiId, signal: AbortSignal, progress: (fraction: number) => void) {
  const hill = await publishedHill(id, signal, { fresh: true })
  const staging = new Directory(Paths.cache, 'ski-' + randomUUID())
  staging.create()
  let published = false
  try {
    await transferHill(
      hill,
      signal,
      async (name, received) => {
        const file = hill.files[name]
        const kept = new File(cache(), cacheName([name, file]))
        return kept.exists && kept.size === file.bytes ? kept.bytes() : download(file.path, signal, received)
      },
      sha256,
      async (name, bytes) => new File(staging, flat(name)).write(bytes),
      progress,
    )
    if (signal.aborted) throw Error('Cancelled')
    new File(staging, LIST).write(JSON.stringify(hill))
    saved().create({ idempotent: true, intermediates: true })
    const name = id + '-' + hill.version
    const older = copies(id)
    // The same version again replaces a copy that was damaged.
    for (const dir of older) if (dir.name === name) dir.delete()
    await staging.move(new Directory(saved(), name))
    published = true
    for (const dir of older) if (dir.exists) dir.delete()
  } finally {
    // Directory.move also changes the URI of the Directory instance.
    if (!published && staging.exists) staging.delete()
  }
}
