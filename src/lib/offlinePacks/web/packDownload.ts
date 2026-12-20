/**
 * Downloading a web pack (`docs/offline-packs.md`, **The web**): the elevation tiles into the pack
 * cache under their own addresses, then the snapshots through the shared `transferPack`, then the
 * record, which commits it. A refresh writes the snapshots' next generation and swaps the manifest
 * (`nextGeneration`), so a refresh that stops halfway leaves the pack as it was.
 *
 * Every save of the record is `updatePack`, which writes only while the pack is still there: a pack removed
 * while it downloads (the storage dialog, another tab) stays removed, and the download stops with
 * `PackRemovedError`.
 *
 * Runs in the page while it is open. A tile already held (this pack's earlier run, or another pack)
 * is not fetched again, so resuming fetches only what is missing.
 */
import { nextGeneration } from '../generation'
import { PACK_MAX_BYTES } from '../model'
import { isPng } from '../png'
import { transferPack, type PackIO, type PackProgress } from '../transfer'
import {
  elevationResource,
  markRefreshing,
  PACK_BYTES_HEADER,
  planWebPack,
  readyWebPack,
  withManifest,
  withoutRefreshMark,
  type WebPackRecord,
} from '../webPacks'
import { packCache, packFileUrl, PackRemovedError, updatePack } from './packIndex'

/** Tile requests at once: the AWS bucket answers fast, and the page stays responsive. */
const LANES = 4
/** The record is saved this often while tiles arrive, so a closed page resumes near where it stopped. */
const SAVE_EVERY = 64

const stored = (body: Uint8Array, type: string) =>
  new Response(body.slice().buffer, {
    status: 200,
    headers: { 'Content-Type': type, [PACK_BYTES_HEADER]: String(body.length) },
  })

const aborted = (signal: AbortSignal) => {
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError')
}

/** A tile's bytes; null where the host has none (204, 403, 404). Anything else fails the download. */
async function getTile(url: string, signal: AbortSignal): Promise<Uint8Array | null> {
  // `no-store`: the service worker does not copy it into its own tile cache too (`keptTile`).
  const response = await fetch(url, { signal, cache: 'no-store' })
  if (response.status === 204 || response.status === 403 || response.status === 404) return null
  // Only a readable whole tile is kept (`docs/app-updates-and-caching.md`, Third-party tiles).
  if (response.status !== 200 || response.type === 'opaque')
    throw Error(`The elevation server answered ${response.status}.`)
  const body = new Uint8Array(await response.arrayBuffer())
  if (!isPng(body)) throw Error('The elevation server returned an invalid tile.')
  return body
}

function snapshotIO(id: string, cache: Cache, signal: AbortSignal): PackIO {
  const unused = () => {
    throw Error('Not used for a web pack.')
  }
  return {
    get: unused,
    archive: unused,
    decodePng: unused,
    async getJson(url) {
      aborted(signal)
      const response = await fetch(url, { signal })
      if (!response.ok) throw Error(`The forecast server answered ${response.status}.`)
      return response.json()
    },
    async write(file, body) {
      await cache.put(packFileUrl(id, file), stored(body, 'application/json'))
    },
    now: () => new Date(),
  }
}

export interface DownloadOptions {
  signal: AbortSignal
  onProgress: (progress: PackProgress) => void
}

/** Fetches the tiles the record lists that the cache does not hold; returns the held count, bytes and the host's gaps. */
async function fetchTiles(record: WebPackRecord, cache: Cache, { signal, onProgress }: DownloadOptions, total: number) {
  const queue = [...record.tiles]
  const missing = new Set<string>()
  let done = 0,
    bytes = 0,
    held = 0,
    saved = 0
  const lane = async () => {
    while (queue.length) {
      aborted(signal)
      const url = queue.shift()!
      const kept = await cache.match(url)
      let size = kept ? Number(kept.headers.get(PACK_BYTES_HEADER)) : NaN
      if (kept && !Number.isFinite(size)) size = (await kept.arrayBuffer()).byteLength
      if (!kept) {
        const body = await getTile(url, signal)
        aborted(signal)
        if (body) {
          await cache.put(url, stored(body, 'image/png'))
          size = body.length
        } else missing.add(url)
      }
      if (Number.isFinite(size)) {
        bytes += size
        held++
        if (bytes > PACK_MAX_BYTES)
          throw Error(`This area's terrain exceeds ${PACK_MAX_BYTES / 1e6} MB. Choose a smaller area.`)
      }
      done++
      if (done % 8 === 0) onProgress({ done, total, bytes })
      if (done - saved >= SAVE_EVERY) {
        saved = done
        await updatePack({ ...record, missing: [...missing], bytes })
      }
    }
  }
  await Promise.all(Array.from({ length: LANES }, lane))
  onProgress({ done, total, bytes })
  return { held, bytes, missing: [...missing] }
}

/**
 * Downloads (or resumes, or repairs) a pack and commits it. The record, already saved by whoever started
 * the download, is saved again with every tile it needs before the first is fetched; the finished
 * manifest is written last. Snapshots are written as the record's next generation when it already has
 * some, so a repair never overwrites what is shown.
 */
export async function downloadPack(record: WebPackRecord, options: DownloadOptions): Promise<WebPackRecord> {
  const plan = planWebPack(record.pack.selector, record.contents)
  if (plan.problem) throw Error(plan.problem)
  const cache = (await packCache(true))!
  const start = { ...record, tiles: record.state === 'ready' ? record.tiles : plan.tileUrls }
  await updatePack(start)
  const total = start.tiles.length + plan.snapshots.length
  const tiles = await fetchTiles(start, cache, options, total)
  const elevation = elevationResource(tiles.held, tiles.bytes, new Date())
  if (start.state === 'ready') {
    // A repair: the tiles are back; the snapshots are fetched again as a new generation.
    const repaired = readyWebPack(
      start,
      elevation,
      start.pack.resources.filter((r) => r.kind === 'snapshot'),
      tiles.missing,
    )
    await updatePack(repaired)
    return plan.snapshots.length ? refreshPack(repaired, options) : repaired
  }
  const generation = start.pack.generation
  const snapshots = plan.snapshots.length
    ? await transferPack(
        {
          selector: start.pack.selector,
          request: { avalanche: !!start.contents.avalanche, weather: !!start.contents.weather },
          generation,
        },
        snapshotIO(start.pack.id, cache, options.signal),
        options.signal,
        (p) => options.onProgress({ done: start.tiles.length + p.done, total, bytes: tiles.bytes + p.bytes }),
      )
    : []
  aborted(options.signal)
  const finished = readyWebPack(start, elevation, snapshots, tiles.missing)
  await updatePack(finished)
  return finished
}

/**
 * Fetches the snapshots again as the next generation, swaps the manifest, then deletes the old files.
 * The record is marked as refreshing before the first new file is written, so a tidy in another tab
 * leaves the new files alone (`orphanEntries`); the commit clears the mark, and so does a failure or a
 * pause, leaving the pack as it was. The old generation's files are deleted only after the new record
 * is saved, and the new record is saved only once every file it names is held.
 */
export async function refreshPack(record: WebPackRecord, options: DownloadOptions): Promise<WebPackRecord> {
  const cache = (await packCache(true))!
  const committed = withoutRefreshMark(record)
  const marked = markRefreshing(committed, new Date())
  await updatePack(marked)
  let next: WebPackRecord, obsolete: string[]
  try {
    const resources = await transferPack(
      {
        selector: record.pack.selector,
        request: { avalanche: !!record.contents.avalanche, weather: !!record.contents.weather },
        generation: marked.refreshing!.generation,
      },
      snapshotIO(record.pack.id, cache, options.signal),
      options.signal,
      options.onProgress,
    )
    aborted(options.signal)
    // A refresh that outlived its mark may have lost a file to a tidy: commit only what is there.
    for (const resource of resources)
      if (!(await cache.match(packFileUrl(record.pack.id, resource.file))))
        throw Error('A forecast file was removed while the area was refreshed. Refresh it again.')
    const swap = nextGeneration(committed.pack, resources)
    obsolete = swap.obsolete
    next = withManifest(committed, swap.pack)
    await updatePack(next)
  } catch (error) {
    // The pack as it was, without the mark; the half-written files go with the next tidy.
    if (!(error instanceof PackRemovedError)) await updatePack(committed).catch(() => undefined)
    throw error
  }
  for (const file of obsolete) await cache.delete(packFileUrl(record.pack.id, file))
  return next
}
