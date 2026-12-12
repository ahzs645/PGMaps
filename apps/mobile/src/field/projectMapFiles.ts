import { randomUUID } from 'expo-crypto'
import { File, Paths, Directory } from 'expo-file-system'
import * as Picker from 'expo-document-picker'
import { fieldPdf } from '../../modules/field-pdf'
import { checkProjectMap, type ProjectMap, type PaperMap } from '@/lib/fieldNotes/projectMaps'
import { fontRanges } from '@/lib/fieldNotes/streetTransfer'
import { localStyle } from '@/lib/fieldNotes/streetStyle'
import { checkSize, inspectSheets, type FieldSheet } from './sheets'
import { drawSheet } from '@/lib/fieldNotes/sheetTiles'
import { sheetStyle } from './sheetStyle'
import { imageFile } from './importSheets'
import { streetFiles } from '../offline/files'
import type { Area } from '../offline/area'

export async function fromArea(area: Area): Promise<ProjectMap> {
  const { tiles, fonts } = await streetFiles(area, fontRanges)
  return { kind: 'streets', name: area.name, date: area.savedAt, tiles, fonts }
}
export async function fromPage(sheet: FieldSheet): Promise<PaperMap> {
  const { page, corners, errorM, crs, name } = sheet
  const image = await imageFile(sheet).bytes()
  return { kind: 'pdf', name, image, registration: { page, corners, errorM, crs } }
}
export async function pickProjectPdf(page: number, tiled: boolean): Promise<PaperMap | undefined> {
  const renderer = fieldPdf
  if (!renderer) throw Error('This build cannot render PDF maps. Prepare the map in Explorer first.')
  const result = await Picker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true })
  if (result.canceled) return
  const asset = result.assets[0]
  const file = new File(asset.uri)
  const image = new File(Paths.cache, randomUUID() + '.jpg')
  try {
    checkSize(file.size)
    const source = await file.bytes()
    const { pages } = await inspectSheets(source)
    const selected = pages.find((p) => p.registration.page === page)
    if (!selected)
      throw Error('Choose a registered page. Available pages · ' + pages.map((p) => p.registration.page).join(', '))
    const renders = await drawSheet(selected, tiled, async (crop) => {
      await renderer.render(file.uri, image.uri, page, crop.box, crop.width, crop.height)
      return image.bytes()
    })
    return {
      kind: 'pdf',
      name: asset.name.slice(0, 180),
      registration: selected.registration,
      ...renders,
      source,
    }
  } finally {
    if (image.exists) image.delete()
    if (file.uri.startsWith(Paths.cache.uri.replace(/\/$/, '') + '/DocumentPicker/') && file.exists) file.delete()
  }
}
// Never interpolate a file path from a project. Only local, verified bytes reach MapLibre.
const staged = new WeakMap<ProjectMap, Directory>()
let checkedCache = false
function preparedFolder() {
  const root = new Directory(Paths.cache, 'field-maps')
  if (!checkedCache) {
    checkedCache = true
    // Reclaim abandoned render copies after an app restart. Project files and
    // the device's own downloads live outside this cache.
    try {
      if (root.exists)
        for (const item of root.list()) {
          if (item instanceof Directory && /^[a-f0-9-]{36}$/i.test(item.name)) item.delete()
        }
    } catch {
      // The system can evict the cache independently.
    }
  }
  return new Directory(root, randomUUID())
}
export function discardProjectMap(map: ProjectMap) {
  const folder = staged.get(map)
  staged.delete(map)
  try {
    if (folder?.exists) folder.delete()
  } catch {
    /* Cache storage is reclaimable. */
  }
}
export async function stageMap(map: ProjectMap) {
  checkProjectMap(map)
  const folder = preparedFolder()
  folder.create({ intermediates: true })
  staged.set(map, folder)
  try {
    if (map.kind === 'pdf') {
      await new File(folder, 'sheet.jpg').write(map.image)
      for (const [i, bytes] of (map.quadrants ?? []).entries()) await new File(folder, 'q' + i + '.jpg').write(bytes)
    } else {
      await new File(folder, 'map.pmtiles').write(map.tiles)
      for (const [i, body] of map.fonts.entries()) await new File(folder, fontRanges[i] + '.pbf').write(body)
    }
  } catch (e) {
    discardProjectMap(map)
    throw e
  }
}
export function projectMapStyle(m: ProjectMap, dark: boolean) {
  const folder = staged.get(m)
  if (!folder) return { style: localStyle(undefined, '', dark), labels: false }
  if (m.kind === 'pdf')
    return {
      style: sheetStyle(
        new File(folder, 'sheet.jpg').uri,
        m.registration.corners,
        m.quadrants?.map((_, i) => new File(folder, 'q' + i + '.jpg').uri),
      ),
      labels: false,
    }
  return { style: localStyle(new File(folder, 'map.pmtiles').uri, folder.uri, dark), labels: true }
}
