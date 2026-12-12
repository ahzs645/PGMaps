/**
 * Where the app keeps its data on the phone: the app's own document folder, which the system does
 * not clear and which is not shared with other apps.
 *
 *   field-review/state.json     packs (as their KML), observations, basemap choice
 *   field-review/photos/        photos attached to observations
 *   field-review/basemaps/      PMTiles archives the crew added
 *
 * The state is written to a new file and moved over the old one, so a crash mid-write leaves the
 * last good copy. A state file that cannot be read whole is kept aside under a dated name and never
 * overwritten; the app starts empty and says so.
 */
import { toByteArray } from 'base64-js'
import { imageBody, maxImage, photoData, imageHint } from '@/lib/fieldNotes/notebook'
import { Directory, File, Paths, FileMode } from 'expo-file-system'
import { PMTILES_HEADER_BYTES, readPmtilesHeader, type PmtilesHeader } from '../basemap/pmtilesHeader'
import { EMPTY_STATE, parseAppState, serializeAppState, type AppState } from './state'

const root = () => new Directory(Paths.document, 'field-review')
const photosDir = () => new Directory(root(), 'photos')
const basemapsDir = () => new Directory(root(), 'basemaps')

function ensure(dir: Directory) {
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
  return dir
}

const safeName = (name: string) => name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100) || 'file'

export async function loadState(): Promise<{ state: AppState; notice?: string }> {
  const file = new File(ensure(root()), 'state.json')
  if (!file.exists) return { state: EMPTY_STATE }
  const text = await file.text()
  try {
    return { state: parseAppState(text) }
  } catch (error) {
    const aside = new File(root(), `state-unreadable-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
    file.copySync(aside)
    return {
      state: EMPTY_STATE,
      notice: `Saved data could not be read (${(error as Error).message}) and was kept aside as ${aside.name}. The app started empty.`,
    }
  }
}

export async function saveState(state: AppState): Promise<void> {
  const dir = ensure(root())
  const next = new File(dir, 'state.next.json')
  await next.write(serializeAppState(state))
  await next.move(new File(dir, 'state.json'), { overwrite: true })
}

export async function loadImage(name: string) {
  const file = new File(photosDir(), name)
  if (!file.exists) throw Error('A saved photo is missing. Remove it or choose a replacement.')
  if (file.size > maxImage) throw Error(imageHint)
  return photoData(await file.base64())
}
export async function storeImage(image: string, id: string) {
  const bytes = toByteArray(imageBody(image))
  const name =
    safeName(id) +
    '.' +
    (image.startsWith('data:image/png') ? 'png' : image.startsWith('data:image/webp') ? 'webp' : 'jpg')
  const file = new File(ensure(photosDir()), name)
  try {
    await file.write(bytes)
  } catch (e) {
    if (file.exists) file.delete()
    throw e
  }
  return name
}
export function photoUri(name: string): string {
  return new File(photosDir(), name).uri
}

export async function photoBytes(name: string): Promise<Uint8Array> {
  return new File(photosDir(), name).bytes()
}

export function deletePhoto(name: string) {
  const file = new File(photosDir(), name)
  if (file.exists) file.delete()
}

/** Reads a picked file as text (a pack's KML) or, for a KMZ, as bytes. */
export async function readPicked(uri: string): Promise<{ text?: string; bytes?: Uint8Array }> {
  const file = new File(uri)
  if (/\.kmz$/i.test(file.name)) return { bytes: await file.bytes() }
  return { text: await file.text() }
}

/** Checks a picked PMTiles archive's header and copies it into the basemap folder. */
export async function addBasemap(uri: string, name: string): Promise<{ file: string; header: PmtilesHeader }> {
  const source = new File(uri)
  const handle = source.open()
  let header: PmtilesHeader
  try {
    header = readPmtilesHeader(handle.readBytesSync(PMTILES_HEADER_BYTES))
  } finally {
    handle.close()
  }
  const file = safeName(name.toLowerCase().endsWith('.pmtiles') ? name : `${name}.pmtiles`)
  await source.copy(new File(ensure(basemapsDir()), file), { overwrite: true })
  return { file, header }
}

export function basemapUri(file: string): string {
  return new File(basemapsDir(), file).uri
}

export function deleteBasemap(file: string) {
  const f = new File(basemapsDir(), file)
  if (f.exists) f.delete()
}

/** Writes an export into the cache folder for the share sheet; returns its URI. */
export async function writeExport(name: string, content: string | Uint8Array | Uint8Array[]): Promise<string> {
  const file = new File(Paths.cache, safeName(name))
  if (Array.isArray(content)) {
    file.create()
    try {
      const handle = file.open(FileMode.WriteOnly)
      try {
        for (const part of content) await handle.writeBytes(part)
      } finally {
        handle.close()
      }
    } catch (error) {
      if (file.exists) file.delete()
      throw error
    }
  } else await file.write(content)
  return file.uri
}
