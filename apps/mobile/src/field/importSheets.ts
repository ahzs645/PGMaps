import { gridOffset, gridReading } from '@/lib/fieldNotes/elevationGrid'
import { randomUUID } from 'expo-crypto'
import { pickDocument, releaseDocument } from '../native/documents'
import { File, FileMode, Directory, Paths } from 'expo-file-system'
import { fieldPdf } from '../../modules/field-pdf'
import { checkSize, inspectSheets, sheetFile, validSheet, type FieldSheet } from './sheets'
import { checkProjectMap, type PaperMap } from '@/lib/fieldNotes/projectMaps'

// Metro's dev server resolves lazy chunk URLs under apps/mobile. An inline
// require keeps pdf-lib lazy while resolving the shared reader at build time.
export function inspectPdf(data: Uint8Array) {
  return inspectSheets(
    data,
    async () => require('@/lib/geoPdf/georeference') as typeof import('@/lib/geoPdf/georeference'),
  )
}

function directory() {
  return new Directory(Paths.document, 'field-review', 'pdf-sheets')
}
export function imageFile(sheet: FieldSheet) {
  return new File(directory(), sheetFile(sheet))
}

export function gridFile(sheet: FieldSheet) {
  return new File(directory(), sheet.id + '.f32')
}
export async function elevationAt(map: PaperMap | FieldSheet, lon: number, lat: number) {
  const grid = 'id' in map ? map.grid : map.elevation?.grid
  if (!grid) return
  const offset = gridOffset(grid, lon, lat)
  if (offset === undefined) return 'Outside elevation grid'
  let data: Uint8Array
  if ('id' in map) {
    const handle = gridFile(map).open(FileMode.ReadOnly)
    try {
      handle.offset = offset
      data = await handle.readBytes(4)
    } finally {
      handle.close()
    }
  } else data = map.elevation!.bytes.subarray(offset, offset + 4)
  return gridReading(grid, new DataView(data.buffer, data.byteOffset, data.length).getFloat32(0, true))
}
export function eraseSheet(sheet: FieldSheet) {
  const f = imageFile(sheet)
  if (f.exists) f.delete()
  if (sheet.grid && gridFile(sheet).exists) gridFile(sheet).delete()
}

export async function saveTiff(map: PaperMap, save: (pages: FieldSheet[]) => Promise<void>) {
  checkProjectMap(map)
  const page: FieldSheet = {
    ...map.registration,
    id: randomUUID(),
    format: 'geotiff',
    name: map.name,
    addedAt: new Date().toISOString(),
    bytes: map.image.byteLength,
    grid: map.elevation?.grid,
  }
  const folder = directory()
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true })
  const file = imageFile(page)
  try {
    await file.write(map.image)
    if (map.elevation) {
      const samples = gridFile(page)
      await samples.write(map.elevation.bytes)
      if (samples.size !== map.elevation.bytes.length) throw Error('Could not save the elevation grid.')
    }
    if (!validSheet(page) || file.size !== page.bytes) throw Error('Could not save the GeoTIFF image.')
    await save([page])
    return page
  } catch (error) {
    eraseSheet(page)
    throw error
  }
}

/** Import only the georeferenced portion. A failed render or state write leaves the previous selection alone. */
export async function importSheets(save: (pages: FieldSheet[]) => Promise<void>) {
  if (!fieldPdf) throw Error('Install a build with the field PDF renderer to add a sheet.')
  const asset = await pickDocument('pdf')
  if (!asset) return
  const source = new File(asset.uri)
  const pages: FieldSheet[] = []
  const created: File[] = []
  try {
    checkSize(source.size)
    const inspected = await inspectPdf(await source.bytes())
    const name =
      asset.name
        .replace(/\.pdf$/i, '')
        .trim()
        .slice(0, 180) || 'Map sheet'
    const folder = directory()
    if (!folder.exists) folder.create({ intermediates: true, idempotent: true })
    const addedAt = new Date().toISOString()
    for (const { width, height, box, registration } of inspected.pages) {
      const page = { ...registration, id: randomUUID(), name, addedAt, bytes: 0 }
      const out = imageFile(page)
      created.push(out)
      await fieldPdf.render(source.uri, out.uri, registration.page, box, width, height)
      page.bytes = out.size
      if (!validSheet(page)) throw Error('Could not save the map image.')
      pages.push(page)
    }
    await save(pages)
    return { pages, notices: inspected.notices }
  } catch (e) {
    for (const file of created) if (file.exists) file.delete()
    throw e
  } finally {
    // Only the picker-created cache copy belongs to us.
    releaseDocument(asset.uri)
  }
}
