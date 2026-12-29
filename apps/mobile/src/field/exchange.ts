import { readPackage, type ChooseLayers } from '@/lib/fieldNotes/packageReader'
import { readShapefiles } from '@/lib/fieldNotes/shapefileReader'
import * as Sharing from 'expo-sharing'
import { randomUUID } from 'expo-crypto'
import { File } from 'expo-file-system'
import { Alert } from 'react-native'
import { openMappingFile, gpx } from '@/lib/fieldNotes/interchange'
import { fitTracks, isFitFile, watchNotes } from '@/lib/fieldNotes/watch'
import { maxFile, largeFile, serializeNotes, type FieldNote } from '@/lib/fieldNotes/notebook'
import { deletePhoto, loadImage, storeImage, writeExport } from '../storage/expoStorage'
import type { AppState } from '../storage/state'
import { applyNotes, entries } from './notes'

export async function collectNotes(state: AppState, only?: string, include?: (id: string) => boolean) {
  const notes: FieldNote[] = []
  let size = 0
  for (const [id, { note, photo, morePhotos }] of entries(state)) {
    if ((only !== undefined && only !== id) || (include && !include(id))) continue
    async function read(name: string, index: number) {
      try {
        return await loadImage(name)
      } catch {
        throw Error((note.title || note.kind + ' ' + id) + ' · photo ' + index + ' is missing or unreadable.')
      }
    }
    if (photo) {
      note.image = await read(photo, 1)
      size += note.image.length
      if (size > maxFile) throw Error(largeFile)
    }
    for (const [i, p] of (morePhotos ?? []).entries()) {
      const image = await read(p.photo, i + 2)
      size += image.length
      if (size > maxFile) throw Error(largeFile)
      ;(note.morePhotos ??= []).push({
        image,
        caption: p.caption,
        ink: p.ink,
        capture: p.capture,
        alignment: p.alignment,
      })
    }
    notes.push(note)
  }
  return notes
}
export async function shareNotes(state: AppState, only?: string, include?: (id: string) => boolean) {
  if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable.')
  const notes = await collectNotes(state, only, include)
  // Each share has its own file in case a recipient is still reading the previous one.
  const uri = await writeExport(
    (only ? 'Field-note-' : 'Field-notes-') + Date.now() + '.geojson',
    serializeNotes(notes),
  )
  // Preparation ends here. The system controls dismissal and cannot report delivery.
  void Sharing.shareAsync(uri, { mimeType: 'application/geo+json', dialogTitle: 'Share field notes' }).catch(
    (error: Error) => Alert.alert('Could not share field notes', error.message),
  )
}

export async function shareGpx(state: AppState) {
  const data = gpx(Array.from(entries(state).values(), (v) => v.note))
  const uri = await writeExport('Field-' + Date.now() + '.gpx', data)
  await Sharing.shareAsync(uri, { mimeType: 'application/gpx+xml', dialogTitle: 'Share GPX' })
}
export async function openNotes(
  asset: { url: string; name: string },
  state: AppState,
  update: (edit: (s: AppState) => AppState) => Promise<void>,
  choose: ChooseLayers,
) {
  if (/\.km[zl]$/i.test(asset.name))
    throw Error('Use Packs and basemaps → Open field pack for an issued road pack. Open other KML files in Library.')
  if (/\.(pdf|pmtiles)$/i.test(asset.name)) throw Error('Open this map from Field → Packs and basemaps.')
  if (/\.pgmaps\.zip$/i.test(asset.name)) throw Error('Use Offline project → Open project for a project file.')
  const file = new File(asset.url)
  if (file.size > maxFile) throw Error(largeFile)
  const at = new Date().toISOString()
  async function openPackage() {
    const { deserializeDatabaseAsync } = await import('expo-sqlite')

    const db = await deserializeDatabaseAsync(await file.bytes())
    try {
      return await readPackage((sql) => db.getAllAsync(sql), randomUUID, at, state.forms, choose)
    } finally {
      await db.closeAsync()
    }
  }
  // By name alone here: reading every file's bytes to look for a signature would double a large one's memory.
  const notes = isFitFile(asset.name, new Uint8Array())
    ? watchNotes(fitTracks(await file.bytes()), randomUUID, at)
    : /\.zip$/i.test(asset.name)
      ? await readShapefiles(await file.bytes(), randomUUID, at, choose)
      : /\.gpkg$/i.test(asset.name)
        ? await openPackage()
        : openMappingFile(await file.text(), randomUUID, at)
  if (notes.length) return installNotes(notes, state, update)
}
export async function installNotes(
  notes: FieldNote[],
  state: AppState,
  update: (edit: (s: AppState) => AppState) => Promise<void>,
  additional?: (s: AppState) => AppState,
) {
  const previous = entries(state)
  const matches = notes.filter((n) => previous.has(n.id))
  const count = (n: number) => (n === 1 ? '1 item' : n + ' items')
  const message = matches.length
    ? 'Replace ' +
      count(matches.length) +
      ', including photos, and add ' +
      count(notes.length - matches.length) +
      '? Other items stay on this device.'
    : 'Add ' + count(notes.length) + ' to this device?'
  const approved = await new Promise<boolean>((resolve) =>
    Alert.alert(
      'Open field notes?',
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        {
          text: matches.length ? 'Replace matches' : 'Add',
          style: matches.length ? 'destructive' : 'default',
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  )
  if (!approved) return
  const photos = new Map<string, string>()
  try {
    for (const n of notes) {
      if (n.image) photos.set(n.id, await storeImage(n.image, randomUUID()))
      for (const [i, p] of (n.morePhotos ?? []).entries())
        photos.set(n.id + ':' + i, await storeImage(p.image, randomUUID()))
    }
    await update((s) => {
      if (s.observations !== state.observations || s.surveys !== state.surveys)
        throw Error('Field notes changed. Please reopen the file.')
      const updated = applyNotes(s, notes, photos)
      return additional ? additional(updated) : updated
    })
  } catch (e) {
    for (const name of photos.values()) deletePhoto(name)
    throw e
  }
  for (const n of matches) {
    const photo = previous.get(n.id)?.photo
    if (photo) deletePhoto(photo)
    for (const p of previous.get(n.id)?.morePhotos ?? []) deletePhoto(p.photo)
  }
  return notes
}
