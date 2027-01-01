// A download's terrain and conditions on the phone: the files of `@/lib/offlinePacks` in the area's own folder
// (Documents/map-areas/<uuid>), beside the street archive and records. The manifest (pack.json) is written last and
// replaced by rename, so the phone never reads half a pack (docs/offline-packs.md).
import { Directory, File } from 'expo-file-system'
import { fetch } from 'expo/fetch'
import { decode } from 'fast-png'
import { SITE } from '@/lib/mapApps/links'
import { selectorShape } from '@/lib/offlinePacks/coverage'
import {
  NEXT_MANIFEST,
  nextGeneration,
  orphanFiles,
  previousGeneration,
  PREVIOUS_MANIFEST,
  restoreGeneration,
} from '@/lib/offlinePacks/generation'
import { repairSources, validatePack, type FileFacts } from '@/lib/offlinePacks/jobs'
import {
  PACK_FORMAT,
  PACK_MANIFEST,
  PACK_MAX_BYTES,
  packSummary,
  readPack,
  type ExtraSourceId,
  type Pack,
  type PackRequest,
} from '@/lib/offlinePacks/model'
import {
  validAvalancheSnapshot,
  validWeatherSnapshot,
  type AvalancheSnapshot,
  type WeatherSnapshot,
} from '@/lib/offlinePacks/snapshots'
import type { PackTerrainFiles } from '@/lib/offlinePacks/style'
import { transferPack, type PackIO, type PackProgress } from '@/lib/offlinePacks/transfer'
import type { TileCheckpoint } from '@/lib/fieldNotes/streetTransfer'
import type { Area, Selection } from './area'
import { packSelector } from './packRequest'

const userAgent = 'PGMaps-Field/0.1 (' + SITE + ')'

function phoneIO(dir: Directory, signal: AbortSignal, checkpoint?: TileCheckpoint): PackIO {
  // expo/fetch rejects an aborted request or body read with its own message; a pause is not a failure.
  const unlessAborted = (e: unknown) => {
    throw signal.aborted ? Error('Cancelled') : e
  }
  async function request(url: string) {
    const response = await fetch(url, { signal, headers: { 'User-Agent': userAgent } }).catch(unlessAborted)
    if (response.status === 204 || response.status === 404) return null
    if (response.status !== 200)
      throw Error('Download failed (' + response.status + '). Check the connection and try again.')
    return response
  }
  return {
    async get(url) {
      const response = await request(url)
      return response ? new Uint8Array(await response.arrayBuffer().catch(unlessAborted)) : null
    },
    async getJson(url) {
      const response = await request(url)
      return response ? response.json().catch(unlessAborted) : null
    },
    async archive(name) {
      const file = new File(dir, name)
      if (file.exists) file.delete()
      file.create()
      const handle = file.open()
      return {
        append: async (body) => handle.writeBytes(body),
        async finish(prefix) {
          handle.offset = 0
          await handle.writeBytes(prefix)
          handle.close()
        },
      }
    },
    write: async (name, body) => new File(dir, name).write(body),
    decodePng: (bytes) => {
      const image = decode(bytes)
      return {
        width: image.width,
        height: image.height,
        channels: image.channels,
        data: image.data,
        palette: image.palette,
      }
    },
    checkpoint,
    // Derived tiles take about 100 ms each on the JS thread: give the UI a frame between batches.
    breathe: () => new Promise((resolve) => setTimeout(resolve, 0)),
    now: () => new Date(),
  }
}

/** Downloads the pack into `dir` (a download's staging folder) and writes its manifest. */
export async function writePack(
  dir: Directory,
  id: string,
  name: string,
  selection: Selection,
  request: PackRequest,
  signal: AbortSignal,
  onProgress: (p: PackProgress) => void,
  checkpoint?: TileCheckpoint,
): Promise<Pack> {
  const selector = packSelector(selection)
  const resources = await transferPack(
    { selector, request, generation: 1 },
    phoneIO(dir, signal, checkpoint),
    signal,
    onProgress,
  )
  const pack: Pack = {
    format: PACK_FORMAT,
    id,
    name: name.slice(0, 100),
    selector,
    bounds: selectorShape(selector).bounds,
    createdAt: new Date().toISOString(),
    generation: 1,
    budgetBytes: PACK_MAX_BYTES,
    resources,
  }
  await new File(dir, PACK_MANIFEST).write(JSON.stringify(pack))
  return pack
}

/** What the last refresh replaced, kept to fall back on (`generation.ts`). */
function readPrevious(dir: Directory): Pack | undefined {
  const file = new File(dir, PREVIOUS_MANIFEST)
  if (!file.exists) return
  try {
    return readPack(file.textSync())
  } catch {
    return
  }
}

/**
 * The committed manifest; finishes a swap a crash interrupted between its two steps. A damaged
 * manifest gives way to the one before it, whose files are still in the folder.
 */
export function readManifest(dir: Directory): Pack | undefined {
  const file = new File(dir, PACK_MANIFEST)
  const staged = new File(dir, NEXT_MANIFEST)
  if (!file.exists && staged.exists) void staged.move(file)
  if (!file.exists) return readPrevious(dir)
  try {
    return readPack(file.textSync())
  } catch (e) {
    const previous = readPrevious(dir)
    if (previous) return previous
    throw e
  }
}

/** The `file://` URIs MapLibre draws a pack's terrain from. */
export function terrainFiles(dir: Directory, pack: Pack): PackTerrainFiles {
  const uri = (source: ExtraSourceId) => {
    const r = pack.resources.find((x) => x.source === source)
    return r ? new File(dir, r.file).uri : undefined
  }
  const elevation = pack.resources.find((r) => r.source === 'elevation')
  const derived = pack.resources.find((r) => r.source === 'slope' || r.source === 'aspect' || r.source === 'hillshade')
  return {
    elevation: uri('elevation'),
    slope: uri('slope'),
    aspect: uri('aspect'),
    hillshade: uri('hillshade'),
    range: elevation?.range,
    derivedMinZoom: derived?.minZoom,
    derivedMaxZoom: derived?.maxZoom,
  }
}

export async function readSnapshots(dir: Directory, pack: Pack) {
  const read = async (source: 'avalanche' | 'weather') => {
    const r = pack.resources.find((x) => x.source === source)
    if (!r) return
    const file = new File(dir, r.file)
    if (!file.exists) return
    return JSON.parse(await file.text()) as unknown
  }
  const avalanche = await read('avalanche')
  const weather = await read('weather')
  return {
    avalanche: validAvalancheSnapshot(avalanche) ? (avalanche as AvalancheSnapshot) : undefined,
    weather: validWeatherSnapshot(weather) ? (weather as WeatherSnapshot) : undefined,
  }
}

function facts(dir: Directory): FileFacts[] {
  return dir.list().flatMap((entry) => {
    if (!(entry instanceof File)) return []
    let head: Uint8Array | undefined
    if (entry.name.endsWith('.pmtiles') && entry.size >= 8) {
      const handle = entry.open()
      try {
        head = handle.readBytesSync(8)
      } finally {
        handle.close()
      }
    }
    return [{ name: entry.name, size: entry.size ?? 0, head }]
  })
}

export function inspectPack(dir: Directory, pack: Pack) {
  return validatePack(pack, facts(dir), readPrevious(dir))
}

/** Checks the pack's files and removes any a crash left behind. */
export function checkPack(dir: Directory, pack: Pack) {
  const result = inspectPack(dir, pack)
  removeFiles(dir, result.orphans)
  return result
}

/**
 * Downloads some sources again into a new generation and swaps the manifest: a repair (broken
 * files) or a refresh (the dated snapshots). The old files stay readable until the rename, which
 * happens only once every new file is whole on the phone; a refresh's old forecasts stay after it.
 */
export async function replaceSources(
  dir: Directory,
  pack: Pack,
  sources: readonly ExtraSourceId[],
  signal: AbortSignal,
  onProgress: (p: PackProgress) => void,
): Promise<Pack> {
  if (!sources.length) return pack
  const request: PackRequest = Object.fromEntries(pack.resources.map((r) => [r.source, true]))
  const generation = pack.generation + 1
  const resources = await transferPack(
    { selector: pack.selector, request, generation, only: sources },
    phoneIO(dir, signal),
    signal,
    onProgress,
  )
  const { pack: next } = nextGeneration(pack, resources)
  const files = facts(dir)
  const incomplete = validatePack({ ...next, resources }, files).broken
  if (incomplete.length) {
    removeFiles(
      dir,
      resources.map((r) => r.file),
    )
    throw Error('The new files did not save completely. The earlier copy is still in use.')
  }
  const previous = previousGeneration(pack, sources, validatePack(pack, files).broken)
  if (previous) await new File(dir, PREVIOUS_MANIFEST).write(JSON.stringify(previous))
  await commit(dir, next)
  return next
}

/** Makes `next` the manifest the phone reads, then deletes what neither it nor the previous one names. */
async function commit(dir: Directory, next: Pack) {
  const staged = new File(dir, NEXT_MANIFEST)
  await staged.write(JSON.stringify(next))
  // The one step that changes what the phone reads; readManifest completes it after a crash.
  await staged.move(new File(dir, PACK_MANIFEST), { overwrite: true })
  removeFiles(
    dir,
    orphanFiles(
      next,
      dir.list().map((f) => f.name),
      readPrevious(dir),
    ),
  )
}

function removeFiles(dir: Directory, names: readonly string[]) {
  for (const name of names) {
    const file = new File(dir, name)
    if (file.exists) file.delete()
  }
}

/**
 * Puts damaged sources back to the copy the last refresh replaced, without the network. Returns
 * undefined when no earlier copy of them is whole.
 */
export async function restoreSources(dir: Directory, pack: Pack, sources: readonly ExtraSourceId[]) {
  const previous = readPrevious(dir)
  if (!previous) return
  const files = facts(dir)
  const result = restoreGeneration(
    pack,
    previous,
    sources,
    (r) => !validatePack({ ...previous, resources: [r] }, files).broken.length,
  )
  if (!result) return
  await commit(dir, result.pack)
  return result
}

export function repairPlan(dir: Directory, pack: Pack) {
  return repairSources(pack, checkPack(dir, pack)).filter((s): s is ExtraSourceId => s !== 'streets')
}

export function summaryOf(pack: Pack): NonNullable<Area['pack']> {
  return packSummary(pack)
}
