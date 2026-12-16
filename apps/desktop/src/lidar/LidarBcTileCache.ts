/**
 * LidarBC DEM tiles kept on disk, so an area downloads once rather than every session. The object
 * store sends no CORS headers, so a page can only link its files; the main process is not a page
 * and fetches them itself (`lidarBcTileUrl` decides what it may fetch). The page then reads a tile
 * by byte range from `pgmaps://lidarbc-cache/<key>.tif` (`lidarBcCacheHandler.ts`).
 *
 * A tile is named by the SHA-256 of its URL. LidarBC publishes a product under a new name when it
 * changes it (the year and acquisition are in the file name), so a cached tile is kept as it is and
 * not revalidated. Downloads run one at a time, to a `.part` file renamed only when complete: its
 * length matches the response's and it starts as a TIFF does. Past the budget, the least recently
 * used tiles go, never one the current request uses.
 *
 * Node only, no Electron: the fetch is passed in, so the tests run with a fake.
 */
import { createHash } from 'node:crypto'
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  LIDAR_BC_CACHE_ORIGIN,
  LIDAR_BC_MAX_TILE_BYTES,
  lidarBcTileUrl,
  type LidarBcCacheSummary,
  type LidarBcFetchedTile,
  type LidarBcFetchProgress,
} from '../../../../src/lib/desktop/contract.ts'

/** 20 GB: about thirty 1:20,000 sheets, or three thousand 1:2,500 tiles. */
export const LIDAR_BC_CACHE_BUDGET_BYTES = 20e9
/** Progress is reported every this many bytes. */
const PROGRESS_STEP = 1024 ** 2
const INDEX = 'index.json'

interface Entry {
  url: string
  bytes: number
  fetchedAt: number
  lastUsedAt: number
}

export interface LidarBcTileCache {
  fetch(
    urls: readonly string[],
    options: { signal?: AbortSignal; onProgress?: (p: Omit<LidarBcFetchProgress, 'requestId'>) => void },
  ): Promise<LidarBcFetchedTile[]>
  /** The file for a cache key, if it is held. */
  resolve(key: string): Promise<string | null>
  summary(): Promise<LidarBcCacheSummary>
  clear(): Promise<void>
}

export const tileKey = (url: string) => createHash('sha256').update(url).digest('hex')
export const cacheUrlOf = (key: string) => `${LIDAR_BC_CACHE_ORIGIN}/${key}.tif`

/** Little- and big-endian TIFF and BigTIFF. */
export function looksLikeTiff(head: Uint8Array): boolean {
  if (head.length < 4) return false
  const [a, b, c, d] = head
  return (
    (a === 0x49 && b === 0x49 && (c === 0x2a || c === 0x2b) && d === 0) ||
    (a === 0x4d && b === 0x4d && c === 0 && (d === 0x2a || d === 0x2b))
  )
}

export function createLidarBcTileCache({
  folder,
  fetcher,
  budgetBytes = LIDAR_BC_CACHE_BUDGET_BYTES,
  now = Date.now,
}: {
  folder: string
  fetcher: typeof fetch
  budgetBytes?: number
  now?: () => number
}): LidarBcTileCache {
  let entries: Map<string, Entry> | null = null
  // One cache operation at a time: two requests for one tile must not write the same `.part`.
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work)
    queue = next.catch(() => undefined)
    return next
  }
  const fileOf = (key: string) => path.join(folder, `${key}.tif`)

  async function load() {
    if (entries) return entries
    await mkdir(folder, { recursive: true })
    entries = new Map()
    try {
      const saved = JSON.parse(await readFile(path.join(folder, INDEX), 'utf8')) as Record<string, Entry>
      for (const [key, entry] of Object.entries(saved)) {
        if (!/^[0-9a-f]{64}$/.test(key) || tileKey(entry.url) !== key) continue
        const size = await stat(fileOf(key)).then(
          (s) => s.size,
          () => -1,
        )
        if (size === entry.bytes) entries.set(key, entry)
      }
    } catch {
      // No index yet, or an unreadable one: start empty. Orphaned files are overwritten when fetched again.
    }
    return entries
  }

  async function save(map: Map<string, Entry>) {
    const temporary = path.join(folder, `${INDEX}.tmp`)
    await writeFile(temporary, JSON.stringify(Object.fromEntries(map), null, 1))
    await rename(temporary, path.join(folder, INDEX))
  }

  async function evict(map: Map<string, Entry>, keep: Set<string>) {
    let total = [...map.values()].reduce((sum, e) => sum + e.bytes, 0)
    const oldest = [...map.entries()]
      .filter(([key]) => !keep.has(key))
      .sort((a, b) => a[1].lastUsedAt - b[1].lastUsedAt)
    for (const [key, entry] of oldest) {
      if (total <= budgetBytes) break
      await rm(fileOf(key), { force: true })
      map.delete(key)
      total -= entry.bytes
    }
  }

  async function download(
    url: string,
    key: string,
    signal: AbortSignal | undefined,
    report: (received: number, total: number | null) => void,
  ): Promise<number> {
    const name = url.split('/').at(-1)
    const response = await fetcher(url, { signal, redirect: 'error', credentials: 'omit' })
    if (!response.ok || !response.body) throw Error(`LidarBC answered HTTP ${response.status} for ${name}.`)
    const length = response.headers.get('content-length')
    const total = length && /^\d+$/.test(length) ? Number(length) : null
    if (total !== null && total > LIDAR_BC_MAX_TILE_BYTES) throw Error(`${name} is larger than a LidarBC tile can be.`)
    const part = `${fileOf(key)}.part`
    const handle = await open(part, 'w')
    let received = 0
    let reported = 0
    let checked = false
    try {
      const reader = response.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!checked) {
          if (!looksLikeTiff(value)) throw Error(`${name} is not a GeoTIFF.`)
          checked = true
        }
        received += value.byteLength
        if (received > LIDAR_BC_MAX_TILE_BYTES) throw Error(`${name} is larger than a LidarBC tile can be.`)
        await handle.write(value)
        if (received - reported >= PROGRESS_STEP) {
          reported = received
          report(received, total)
        }
      }
      if (!checked) throw Error(`${name} was empty.`)
      if (total !== null && received !== total)
        throw Error(`${name} stopped at ${received} of ${total} bytes. Try again.`)
      await handle.close()
      await rename(part, fileOf(key))
      return received
    } catch (error) {
      await handle.close().catch(() => undefined)
      await rm(part, { force: true })
      throw error
    }
  }

  return {
    fetch: (urls, { signal, onProgress }) =>
      serial(async () => {
        const map = await load()
        const checked = urls.map((url) => {
          const accepted = lidarBcTileUrl(url)
          if (!accepted) throw Error('Only LidarBC DEM tiles in the object store can be fetched.')
          return accepted
        })
        const keys = new Set(checked.map(tileKey))
        const fetched: LidarBcFetchedTile[] = []
        try {
          for (const [index, url] of checked.entries()) {
            signal?.throwIfAborted()
            const key = tileKey(url)
            const held = map.get(key)
            const progress = { url, index, count: checked.length }
            if (
              held &&
              (await stat(fileOf(key)).then(
                (s) => s.size === held.bytes,
                () => false,
              ))
            ) {
              held.lastUsedAt = now()
              onProgress?.({ ...progress, receivedBytes: held.bytes, totalBytes: held.bytes, state: 'cached' })
              fetched.push({ url, cacheUrl: cacheUrlOf(key), bytes: held.bytes, fromCache: true })
              continue
            }
            onProgress?.({ ...progress, receivedBytes: 0, totalBytes: null, state: 'downloading' })
            const bytes = await download(url, key, signal, (receivedBytes, totalBytes) =>
              onProgress?.({ ...progress, receivedBytes, totalBytes, state: 'downloading' }),
            )
            map.set(key, { url, bytes, fetchedAt: now(), lastUsedAt: now() })
            onProgress?.({ ...progress, receivedBytes: bytes, totalBytes: bytes, state: 'done' })
            fetched.push({ url, cacheUrl: cacheUrlOf(key), bytes, fromCache: false })
          }
        } finally {
          await evict(map, keys)
          await save(map)
        }
        return fetched
      }),
    resolve: async (key) => {
      if (!/^[0-9a-f]{64}$/.test(key)) return null
      const map = await load()
      return map.has(key) ? fileOf(key) : null
    },
    summary: async () => {
      const map = await load()
      return {
        files: map.size,
        bytes: [...map.values()].reduce((sum, e) => sum + e.bytes, 0),
        budgetBytes,
      }
    },
    clear: () =>
      serial(async () => {
        const map = await load()
        for (const key of map.keys()) await rm(fileOf(key), { force: true })
        map.clear()
        await save(map)
      }),
  }
}
