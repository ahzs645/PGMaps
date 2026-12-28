import { checkpoint } from './checkpoint'
import { dataDate } from './inventory'
import { randomUUID } from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import { fetch } from 'expo/fetch'
import type { Place } from '@/lib/mapApps/places'
import { SITE } from '@/lib/mapApps/links'
import { MAX_BYTES, validId, type Area } from './area'
import { transfer, type Download, type Progress } from './transfer'
import { localStyle } from './localStyle'
import { withBase } from '../maps/source'
import { observationFiles } from '../projects/archive'
import { observationArchive } from '@/lib/mapApps/observationTiles'
import { withPackTerrain } from '@/lib/offlinePacks/style'
import type { TerrainView } from '@/lib/offlinePacks/terrain'
import { readManifest, summaryOf, terrainFiles, writePack } from './packFiles'
import { wantsPack } from './packRequest'
import { storedDocument } from './storyMedia'
import { openStoryMedia, storyFile, writeStoryMedia } from './storyMediaFiles'

const root = () => new Directory(Paths.document, 'map-areas')
export function folder(id: string) {
  if (!validId(id)) throw Error('Invalid offline area.')
  return new Directory(root(), id)
}
const archive = (dir: Directory) => new File(dir, 'map.pmtiles')
export async function streetFiles(area: Area, ranges: string[]) {
  const dir = folder(area.id)
  const file = archive(dir)
  if (!area.tiles || !file.exists || file.size > MAX_BYTES)
    throw Error('Saved street map unavailable. Download the area again.')
  return {
    tiles: await file.bytes(),
    fonts: await Promise.all(ranges.map((range) => new File(dir, range + '.pbf').bytes())),
  }
}
export function availableSpace() {
  try {
    return Paths.availableDiskSpace
  } catch {
    return undefined
  }
}

export function downloadFiles(area: Area) {
  try {
    const dir = folder(area.id)
    let records = area.records ? new File(dir, 'records.json').size : 0
    if (records && area.mode === 'projects') {
      for (const file of dir.list())
        if (file instanceof File && (/^observations-\d+\.pmtiles$/.test(file.name) || storyFile.test(file.name)))
          records += file.size
    }
    const tiles = area.tiles ? archive(dir).size : 0
    const pack = area.pack ? area.pack.bytes : 0
    if ((area.records && !records) || (area.tiles && !tiles)) return
    if (area.pack && !new File(dir, 'pack.json').exists) return
    return { records, basemap: area.bytes - records - pack, pack }
  } catch {
    return
  }
}

export function removeFiles(id: string) {
  const dir = folder(id)
  if (dir.exists) dir.delete()
}

// Only unfinished staging directories are disposable. A corrupt index never erases completed downloads.
export function cleanStaging() {
  const dir = root()
  if (dir.exists)
    for (const child of dir.list()) {
      if (child instanceof Directory && child.name.startsWith('pending-') && validId(child.name.slice(8)))
        child.delete()
    }
}

export async function writeArea(
  request: Download,
  cancel: AbortController,
  progress: (p: Progress) => void,
  resumeId?: string,
): Promise<Area> {
  const id = randomUUID()
  const dir = new Directory(root(), 'pending-' + id)
  dir.create({ intermediates: true })
  const { selection, name } = request
  let mediaNote = ''
  const { signal } = cancel
  let handle: ReturnType<File['open']> | undefined
  try {
    if (request.zoom) {
      const file = archive(dir)
      file.create()
      handle = file.open()
    }
    const streets = !!request.zoom || request.includeData
    const stats = streets
      ? await transfer(
          request,
          {
            checkpoint: resumeId ? await checkpoint(resumeId, request) : undefined,
            async get(url) {
              const response = await fetch(url, {
                signal,
                headers: { 'User-Agent': 'PGMaps-Field/0.1 (' + SITE + ')' },
              })
              if (response.status !== 200 && response.status !== 204)
                throw Error('Basemap download failed (' + response.status + '). Check the connection and try again.')
              return new Uint8Array(await response.arrayBuffer())
            },
            write: (file, body) => new File(dir, file).write(body),
            append: (body) => handle!.writeBytes(body),
            async finish(prefix) {
              handle!.offset = 0
              await handle!.writeBytes(prefix)
            },
          },
          signal,
          progress,
        )
      : { bytes: 0, basemapVersion: undefined, tiles: 0, records: 0 }
    handle?.close()
    handle = undefined
    if (request.includeData && selection.mode === 'projects') {
      for (const { name, layer, tiles } of observationFiles(selection.places[0])) {
        const archive = observationArchive(layer)
        if (!archive || archive.bytes !== tiles.bytes) throw Error('Reopen the project to download the current map.')
        if (stats.bytes + tiles.bytes > MAX_BYTES) throw Error('Download exceeds 40 MB. Choose data only.')
        const response = await fetch(withBase(archive.path), { signal })
        if (response.status !== 200) throw Error('Cannot download the observations. Try again later.')
        const data = new Uint8Array(await response.arrayBuffer())
        if (data.length !== tiles.bytes || String.fromCharCode(...data.subarray(0, 8)) !== 'PMTiles\x03')
          throw Error('Incomplete observation archive. Try downloading again.')
        if (signal.aborted) throw Error('Cancelled')
        await new File(dir, name).write(data)
        stats.bytes += data.length
        progress({ done: stats.tiles, total: stats.tiles, bytes: stats.bytes })
      }
      const doc = storedDocument(selection.places[0])
      if (doc?.assets.length) {
        const report = (size: number, done: number) =>
          progress({ done, total: doc.assets.length, bytes: stats.bytes + size, media: true })
        report(0, 0)
        const { saved, bytes } = await writeStoryMedia(dir, doc, MAX_BYTES - stats.bytes, signal, report)
        stats.bytes += bytes
        mediaNote =
          'Saved ' +
          saved +
          ' of ' +
          doc.assets.length +
          ' media files.' +
          (saved < doc.assets.length ? ' Some files were unavailable or too large.' : '')
      }
    }
    let pack: Area['pack']
    if (wantsPack(request.pack)) {
      const before = stats.bytes
      const written = await writePack(
        dir,
        id,
        name,
        selection,
        request.pack!,
        signal,
        (p) => progress({ done: stats.tiles + p.done, total: stats.tiles + p.total, bytes: before + p.bytes }),
        resumeId ? await checkpoint(resumeId, request) : undefined,
      )
      pack = summaryOf(written)
      stats.bytes += pack.bytes
    }
    if (signal.aborted) throw Error('Cancelled')
    await dir.move(folder(id))
    return {
      id,
      name,
      mode: selection.mode,
      coverage: selection.coverage?.slice(0, 160),
      detail: request.zoom,
      camera: selection.camera,
      bounds: selection.bounds,
      versions: request.includeData ? selection.versions : undefined,
      dataDate: request.includeData ? dataDate(selection.places) : undefined,
      note: request.includeData ? [selection.note, mediaNote].filter(Boolean).join(' ') || undefined : undefined,
      savedAt: new Date().toISOString(),
      pack,
      ...stats,
    }
  } catch (e) {
    cancel.abort()
    handle?.close()
    if (dir.exists) dir.delete()
    throw e
  }
}

export async function readArea(area: Area) {
  const dir = folder(area.id)
  if (area.tiles && !archive(dir).exists)
    throw Error('The downloaded map file is missing. Remove this area in Saved and download it again.')
  const places: Place[] = area.records ? JSON.parse(await new File(dir, 'records.json').text()) : []
  if (!Array.isArray(places) || places.length !== area.records)
    throw Error('Incomplete offline records. Download this area again.')
  if (area.mode === 'projects') {
    const doc = storedDocument(places[0])
    if (doc?.assets.length) openStoryMedia(dir, doc)
    for (const { name, tiles } of observationFiles(places[0])) {
      const file = new File(dir, name)
      if (!file.exists || file.size !== tiles.bytes) throw Error('Missing observations. Download this map again.')
      tiles.pmtilesUrl = file.uri
    }
  }
  const note = [
    'Downloaded ' + new Date(area.savedAt).toLocaleString() + '.',
    area.records ? 'Saved readings may be out of date.' : 'Basemap only.',
    area.note,
  ]
    .filter(Boolean)
    .join(' ')
  return { places, note }
}
/**
 * The offline map: the street archive of `area` (or a plain background), with the terrain of
 * `terrain` (the open download, when it holds a pack) drawn under its roads and labels.
 */
export function areaStyle(area: Area, dark: boolean, terrain?: { area: Area; view: TerrainView }) {
  const dir = folder(area.id)
  const style = localStyle(area.tiles ? archive(dir).uri : undefined, dir.uri, dark)
  if (!terrain?.area.pack) return style
  try {
    const packDir = folder(terrain.area.id)
    const pack = readManifest(packDir)
    return pack ? withPackTerrain(style, terrainFiles(packDir, pack), terrain.view, dark) : style
  } catch {
    // An unreadable manifest leaves the streets; the download's page offers a repair.
    return style
  }
}
