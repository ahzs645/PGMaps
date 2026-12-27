// Field metadata lives in SQLite. Large user files stay in the app's documents directory.
import { openDatabaseAsync } from 'expo-sqlite'
import { openFieldStore } from '../persistence/fieldDatabase'
import { toByteArray } from 'base64-js'
import { imageBody, maxImage, photoData, imageHint } from '@/lib/fieldNotes/notebook'
import { Directory, File, Paths, FileMode } from 'expo-file-system'
import { PMTILES_HEADER_BYTES, readPmtilesHeader, type PmtilesHeader } from '../basemap/pmtilesHeader'

const root = () => new Directory(Paths.document, 'field-review')
const photosDir = () => new Directory(root(), 'photos')
const basemapsDir = () => new Directory(root(), 'basemaps')

function ensure(dir: Directory) {
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
  return dir
}

const safeName = (name: string) => name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100) || 'file'

export async function loadState() {
  const db = await openDatabaseAsync('field-library.db', { useNewConnection: true })
  const close = () => db.closeAsync()
  try {
    const store = await openFieldStore(db, async () => {
      const file = new File(ensure(root()), 'state.json')
      return file.exists ? file.text() : null
    })
    return { ...store, close }
  } catch (error) {
    await close()
    throw error
  }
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
/** A photo by its stored name; the folder is made if it is not there. */
export const photoFile = (name: string) => new File(ensure(photosDir()), name)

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
