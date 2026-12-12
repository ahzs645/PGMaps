import { randomUUID } from 'expo-crypto'
import * as DocumentPicker from 'expo-document-picker'
import { File, Directory, Paths } from 'expo-file-system'
import { fieldPdf } from '../../modules/field-pdf'
import { checkSize, inspectSheets, sheetFile, validSheet, type FieldSheet } from './sheets'

function directory() {
  return new Directory(Paths.document, 'field-review', 'pdf-sheets')
}
export function imageFile(sheet: FieldSheet) {
  return new File(directory(), sheetFile(sheet))
}

export function eraseSheet(sheet: FieldSheet) {
  const f = imageFile(sheet)
  if (f.exists) f.delete()
}

/** Import only the georeferenced portion. A failed render or state write leaves the previous selection alone. */
export async function importSheets(save: (pages: FieldSheet[]) => Promise<void>) {
  if (!fieldPdf) throw Error('Install a build with the field PDF renderer to add a sheet.')
  const selection = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    copyToCacheDirectory: true,
    multiple: false,
  })
  if (selection.canceled) return
  const asset = selection.assets[0]
  const source = new File(asset.uri)
  const pages: FieldSheet[] = []
  const created: File[] = []
  try {
    checkSize(source.size)
    const inspected = await inspectSheets(await source.bytes())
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
    if (source.uri.startsWith(Paths.cache.uri.replace(/\/$/, '') + '/DocumentPicker/') && source.exists) source.delete()
  }
}
