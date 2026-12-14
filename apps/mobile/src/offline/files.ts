import { checkpoint } from './checkpoint'
import { dataDate } from './inventory'
import { randomUUID } from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import { fetch } from 'expo/fetch'
import type { Place } from '@/lib/mapApps/places'
import { MAX_BYTES, validId, type Area } from './area'
import { transfer, type Download, type Progress } from './transfer'
import { localStyle } from './localStyle'

const root = () => new Directory(Paths.document, 'map-areas')
function folder(id: string) {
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
    const records = area.records ? new File(dir, 'records.json').size : 0
    const tiles = area.tiles ? archive(dir).size : 0
    if ((area.records && !records) || (area.tiles && !tiles)) return
    return { records, basemap: area.bytes - records }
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
  const { signal } = cancel
  let handle: ReturnType<File['open']> | undefined
  try {
    if (request.zoom) {
      const file = archive(dir)
      file.create()
      handle = file.open()
    }
    const stats = await transfer(
      request,
      {
        checkpoint: resumeId ? await checkpoint(resumeId, request) : undefined,
        async get(url) {
          const response = await fetch(url, {
            signal,
            headers: { 'User-Agent': 'PGMaps-Field/0.1 (https://pgmaps.ahmadjalil.com)' },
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
    handle?.close()
    handle = undefined
    await dir.move(folder(id))
    return {
      id,
      name,
      mode: selection.mode,
      coverage: request.zoom ? selection.coverage?.slice(0, 160) : undefined,
      detail: request.zoom,
      camera: selection.camera,
      bounds: selection.bounds,
      versions: request.includeData ? selection.versions : undefined,
      dataDate: request.includeData ? dataDate(selection.places) : undefined,
      note: request.includeData ? selection.note : undefined,
      savedAt: new Date().toISOString(),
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
  const note = [
    'Downloaded ' + new Date(area.savedAt).toLocaleString() + '.',
    area.records ? 'Saved readings may be out of date.' : 'Basemap only.',
    area.note,
  ]
    .filter(Boolean)
    .join(' ')
  return { places, note }
}
export function areaStyle(area: Area, dark: boolean) {
  const dir = folder(area.id)
  return localStyle(area.tiles ? archive(dir).uri : undefined, dir.uri, dark)
}
