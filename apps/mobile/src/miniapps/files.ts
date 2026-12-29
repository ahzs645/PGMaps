import { Compression } from 'pmtiles'
import { openTrailTiles } from '@/lib/mapApps/trailTiles'
import { randomUUID } from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import { fetch } from 'expo/fetch'
import { downloadMiniMap } from '@/lib/mapApps/miniMapDownload'
import {
  MAX_MINI_APP_BYTES,
  boundedGunzip,
  parseMiniAppManifest,
  readMiniApp,
  type MiniAppManifest,
  type OpenMiniApp,
} from '@/lib/mapApps/miniApp'
import { parseMiniMapIndex, indexReader, type HikingGroups, maxIndexBytes } from '@/lib/mapApps/miniMapIndex'
import { decideImport, sameMapBytes, type ReviewImport } from '@/lib/mapApps/miniMapImport'
import { validId } from '../offline/area'
import { readDocument } from '../native/documents'
import { fieldMiniMapLink } from './url'

type Transfer = {
  review?: ReviewImport<string>
  expectedId?: string
  signal: AbortSignal
  progress: (label: string) => void
}
export type SavedMiniApp = {
  key: string
  generation?: number
  manifest: MiniAppManifest
  uri: string
  bytes: number
  /** The copy the last update replaced, kept until the next update so the update can be undone. */
  previous?: { generation: number; revision?: number; bytes: number }
}
const activeImports = new Set<string>()
const ratings = new WeakMap<SavedMiniApp, HikingGroups>()
const root = () => new Directory(Paths.document, 'mini-apps')
const archive = (dir: Directory) => new File(dir, 'map.pmtiles')
const searchFile = (dir: Directory) => new File(dir, 'index.ndjson')
export async function readMiniMapIndex(app: SavedMiniApp) {
  if (app.manifest.format !== 'pgmaps-minimap-v2') return
  const file = searchFile(folder(app.key, app.generation))
  if (!file.exists || file.size > maxIndexBytes) throw Error('Missing or invalid search index. Import the map again.')
  return parseMiniMapIndex(await file.text(), app.manifest)
}

// Previously installed ZIPs only saved the validated index. Rebuild its
// small colour lookup on opening this map, without materializing search rows.
export async function readSavedHiking(app: SavedMiniApp) {
  if (app.manifest.format !== 'pgmaps-minimap-v2') return
  // Terrain packages already carry the colour input on every trail tile.
  if (app.manifest.layers.some((layer) => layer.hiking)) return
  const existing = ratings.get(app)
  if (existing) return existing
  const file = searchFile(folder(app.key, app.generation))
  if (!file.exists || file.size > maxIndexBytes) return
  const text = await file.text()
  const scan = indexReader(app.manifest)
  await scan.read(text)
  const result = scan.finish()
  ratings.set(app, result)
  return result
}

// Use the same original vector tiles as the web viewer. MapLibre Native
// may only have clipped, overzoomed sections visible in the viewport.
export function openSavedTrailTiles(uri: string) {
  const file = new File(uri)
  return openTrailTiles(
    async (offset, length) => {
      const handle = file.open()
      try {
        handle.offset = offset
        if (offset >= file.size) throw Error('Invalid tile offset')
        return new Uint8Array(await handle.readBytes(Math.min(length, file.size - offset))).buffer
      } finally {
        handle.close()
      }
    },
    async (data, compression) => {
      if (compression === Compression.None) return data
      if (compression !== Compression.Gzip) throw Error('Unsupported compression')
      return boundedGunzip(new Uint8Array(data), 16 * 1024 * 1024, 'Tile exceeds 16 MiB.').buffer
    },
  )
}

const metadata = (dir: Directory) => new File(dir, 'manifest.json')

function folder(key: string, generation = 0) {
  // Only locally generated identifiers are ever used as paths.
  if (!validId(key)) throw Error('Invalid mini map folder.')
  const dir = new Directory(root(), key)
  return generation ? new Directory(dir, 'copy-' + generation) : dir
}

// The UUID is the permanent library/default key. The newest committed directory
// gets its own tile URI, so MapLibre can't serve cached tiles from a prior copy.
// Newest first; 0 is the copy a first import wrote beside them.
function generations(dir: Directory) {
  const found: number[] = []
  for (const item of dir.list()) {
    if (!(item instanceof Directory) || !/^copy-[1-9]\d*$/.test(item.name)) continue
    const n = Number(item.name.slice(5))
    if (Number.isSafeInteger(n)) found.push(n)
  }
  found.sort((a, b) => b - a)
  if (archive(dir).exists || metadata(dir).exists) found.push(0)
  return found
}

const files = (dir: Directory) => [archive(dir), searchFile(dir), metadata(dir)]

function discardGeneration(key: string, generation: number) {
  const dir = folder(key, generation)
  if (generation) {
    if (dir.exists) dir.delete()
  } else for (const file of files(dir)) if (file.exists) file.delete()
}

/** One copy, checked as far as opening it needs. Throws when it is incomplete. */
async function readCopy(key: string, generation: number): Promise<SavedMiniApp> {
  const dir = folder(key, generation)
  const file = archive(dir)
  if (!file.exists || file.size < 127 || file.size > MAX_MINI_APP_BYTES || metadata(dir).size > 1024 * 1024)
    throw Error('Missing or invalid mini map.')
  const manifest = parseMiniAppManifest(JSON.parse(await metadata(dir).text()))
  const index = searchFile(dir)
  if (manifest.format === 'pgmaps-minimap-v2' && (!index.exists || index.size > maxIndexBytes))
    throw Error('Missing or invalid search index.')
  return { key, generation, manifest, uri: file.uri, bytes: file.size + (index.exists ? index.size : 0) }
}

const asPrevious = (copy: SavedMiniApp) => ({
  generation: copy.generation ?? 0,
  revision: copy.manifest.revision,
  bytes: copy.bytes,
})

/**
 * The newest copy that is whole, with the one before it. An update left broken (files lost or cut short
 * after it was committed) falls back to the copy it replaced instead of losing the map.
 */
async function newestCopy(key: string): Promise<SavedMiniApp | undefined> {
  const whole: SavedMiniApp[] = []
  for (const generation of generations(folder(key))) {
    try {
      whole.push(await readCopy(key, generation))
    } catch {
      /* An incomplete copy is passed over; the next update or Remove from device deletes it. */
    }
    if (whole.length === 2) break
  }
  const [current, previous] = whole
  return current && previous ? { ...current, previous: asPrevious(previous) } : current
}

/**
 * Undoes the last update. The kept copy moves to a new generation rather than back to its old one:
 * MapLibre holds tiles by address, so an address is never used for two different copies.
 */
export async function restorePrevious(app: SavedMiniApp): Promise<SavedMiniApp> {
  const saved = await newestCopy(app.key)
  if (!saved?.previous || saved.generation !== app.generation) throw Error('The previous version is no longer saved.')
  const all = generations(folder(app.key))
  const target = folder(app.key, all[0] + 1)
  const from = folder(app.key, saved.previous.generation)
  if (saved.previous.generation) await from.move(target)
  else {
    // Assembled under a name the library does not read, then committed by one rename.
    const staging = new Directory(from, 'restoring')
    if (staging.exists) staging.delete()
    staging.create()
    for (const file of files(from)) if (file.exists) await file.copy(new File(staging, file.name))
    await staging.move(target)
  }
  const restored = await readCopy(app.key, all[0] + 1)
  for (const generation of all) discardGeneration(app.key, generation)
  return restored
}

/** Frees the space the replaced copy takes; the current one stays. */
export function removePrevious(app: SavedMiniApp) {
  if (app.previous) discardGeneration(app.key, app.previous.generation)
}

async function sameFile(a: File, b: File, signal: AbortSignal) {
  if (a.size !== b.size) return false
  const left = a.open()
  try {
    const right = b.open()
    try {
      // Both handles start at zero and advance sequentially.
      return await sameMapBytes(
        { size: a.size, read: (_, length) => left.readBytes(length) },
        { size: b.size, read: (_, length) => right.readBytes(length) },
        signal,
      )
    } finally {
      right.close()
    }
  } finally {
    left.close()
  }
}

export function removeMiniApp(key: string) {
  const dir = folder(key)
  if (dir.exists) dir.delete()
}

export type LibraryItem = SavedMiniApp | { key: string; issue: string }

export async function savedMiniApps(): Promise<LibraryItem[]> {
  const dir = root()
  if (!dir.exists) return []
  const rows: LibraryItem[] = []
  for (const item of dir.list()) {
    if (!(item instanceof Directory)) continue
    const key = item.name
    if (key.startsWith('pending-') && validId(key.slice(8))) {
      if (!activeImports.has(key)) item.delete()
      continue
    }
    if (!validId(key)) continue
    try {
      const current = await newestCopy(key)
      if (!current) throw Error('Missing or invalid mini map.')
      rows.push(current)
    } catch {
      // Broken entries must still be removable without affecting any other copy.
      rows.push({ key, issue: 'Incomplete mini map' })
    }
  }
  return rows
}

function check(signal: AbortSignal) {
  if (signal.aborted) throw Error('Import cancelled.')
}

export const sizeLabel = (n: number) =>
  n < 1048576 ? Math.ceil(n / 1024) + ' KiB' : +(n / 1048576).toFixed(1) + ' MiB'

async function install(file: File, { signal, progress, review, expectedId }: Transfer): Promise<SavedMiniApp> {
  check(signal)
  const copies = (await savedMiniApps()).filter((row): row is SavedMiniApp => 'manifest' in row)
  const stagingId = randomUUID()
  const stagingName = 'pending-' + stagingId
  const pending = new Directory(root(), stagingName)
  pending.create({ intermediates: true })
  activeImports.add(stagingName)
  try {
    const map = archive(pending)
    map.create()
    const input = file.open()
    let output: ReturnType<File['open']> | undefined
    const index = searchFile(pending)
    let indexWriter: ReturnType<File['open']> | undefined
    let result: OpenMiniApp
    let written = 0,
      indexed = 0
    try {
      const writer = map.open()
      output = writer
      const size = file.size
      result = await readMiniApp(
        {
          size,
          read(offset, length) {
            check(signal)
            input.offset = offset
            return input.readBytes(length)
          },
        },
        async (chunk) => {
          check(signal)
          await writer.writeBytes(chunk)
          written += chunk.length
          progress('Checking map · ' + Math.round((100 * written) / size) + '%')
        },
        async (chunk) => {
          check(signal)
          if (!indexWriter) {
            index.create()
            indexWriter = index.open()
          }
          await indexWriter.writeBytes(chunk)
          indexed += chunk.length
          progress('Checking search index · ' + Math.round((100 * (written + indexed)) / size) + '%')
        },
      )
    } finally {
      input.close()
      output?.close()
      indexWriter?.close()
    }
    check(signal)
    if (result.index && (indexed !== result.index.length || index.size !== indexed))
      throw Error('Incomplete map index.')
    if (written !== result.length || map.size !== written) throw Error('Map copy is incomplete.')
    await metadata(pending).write(JSON.stringify(result.manifest))
    check(signal)
    progress('Comparing saved maps…')
    const decision = await decideImport<string, SavedMiniApp>(
      result.manifest,
      copies,
      async (saved) => {
        const dir = folder(saved.key, saved.generation)
        return (
          (await sameFile(map, archive(dir), signal)) &&
          (!result.index || (await sameFile(index, searchFile(dir), signal)))
        )
      },
      review,
      signal,
      expectedId,
    )
    check(signal)
    if (decision.action === 'open') {
      pending.delete()
      return decision.saved
    }
    const previous = decision.action === 'update' ? decision.saved : undefined
    const key = previous?.key ?? stagingId
    const older = previous ? generations(folder(key)) : []
    if (previous && !older.includes(previous.generation ?? 0)) throw Error('Saved map changed. Import again.')
    const generation = previous ? Math.max(...older) + 1 : 0
    const destination = folder(key, generation)
    const uri = archive(destination).uri
    await pending.move(destination)
    // Commit first, and keep the replaced copy so the update can be undone. A crash or cleanup
    // failure can only leave an older copy, which the next update and Remove from device delete.
    for (const n of older) {
      if (n === previous?.generation) continue
      try {
        discardGeneration(key, n)
      } catch {
        /* The new directory is already live. */
      }
    }
    const saved: SavedMiniApp = { key, generation, manifest: result.manifest, uri, bytes: written + indexed }
    if (previous) saved.previous = asPrevious(previous)
    if (result.hiking) ratings.set(saved, result.hiking)
    return saved
  } catch (error) {
    const abandoned = new Directory(root(), stagingName)
    if (abandoned.exists) abandoned.delete()
    throw error
  } finally {
    activeImports.delete(stagingName)
  }
}

/** From a link, a file already on this phone, or (without either) one the person picks. */
export async function importMiniApp(source: string | File | undefined, transfer: Transfer) {
  if (!source) return readDocument('archive', (file) => install(file, transfer))
  if (typeof source !== 'string') return install(source, transfer)
  const { signal, progress } = transfer
  const zip = new File(Paths.cache, 'mini-' + randomUUID() + '.zip')
  const limit = 'The ZIP exceeds the ' + sizeLabel(MAX_MINI_APP_BYTES) + ' limit.'
  const link = fieldMiniMapLink(source)
  try {
    zip.create()
    const writer = zip.open()
    try {
      let lastProgress = 0
      await downloadMiniMap(link, fetch, signal, limit, async (chunk, received) => {
        await writer.writeBytes(chunk)
        if (received - lastProgress >= 512 * 1024) {
          progress('Downloading · ' + sizeLabel(received))
          lastProgress = received
        }
      })
    } finally {
      writer.close()
    }
    return await install(zip, transfer)
  } finally {
    if (zip.exists) zip.delete()
  }
}
