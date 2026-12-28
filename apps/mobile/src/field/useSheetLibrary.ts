import { useMemo, useState } from 'react'
import { Alert } from 'react-native'
import { eraseSheet, imageFile, importSheets, saveTiff } from './importSheets'
import { readDocument } from '../native/documents'
import { useGeoTiff } from './useGeoTiff'
import type { File } from 'expo-file-system'
import { boundsOf, selectedSheet, type FieldSheet } from './sheets'
import type { AppState } from '../storage/state'
import type { FieldMapHandle } from '../components/FieldMap'
import type { RefObject } from 'react'
import { sheetStyle } from './sheetStyle'
import { haptic } from '../components/haptics'

export function useSheetLibrary(
  state: AppState | null,
  update: (edit: (s: AppState) => AppState) => Promise<void>,
  map: RefObject<FieldMapHandle | null>,
  close: () => void,
) {
  const [importing, setImporting] = useState(false)
  const tiff = useGeoTiff()
  const active = selectedSheet(state)
  const style = useMemo(() => (active ? sheetStyle(imageFile(active).uri, active.corners) : undefined), [active])
  function show(page: FieldSheet) {
    close()
    haptic.done()
    setTimeout(() => map.current?.fit(boundsOf(page.corners)), 330)
  }
  function save(pages: FieldSheet[]) {
    return update((s) => ({
      ...s,
      activeArea: undefined,
      sheets: [...pages, ...(s.sheets ?? [])],
      basemap: { kind: 'pdf', id: pages[0].id },
    }))
  }
  async function addTiff(file: File, name: string) {
    const data = await tiff.render(file, name)
    if (!data) return
    const page = await saveTiff(data, save)
    show(page)
  }
  async function add(format: 'pdf' | 'geotiff') {
    if (importing) return
    setImporting(true)
    try {
      if (format === 'geotiff') return await readDocument('tiff', addTiff)
      const result = await importSheets(save)
      if (!result) return
      show(result.pages[0])
      if (result.notices.length || result.pages.length > 1)
        Alert.alert(
          result.pages.length + ' PDF map(s) stored',
          ['Select a page in Packs and basemaps.', ...result.notices].join('\n'),
        )
    } catch (e) {
      Alert.alert(
        format === 'pdf' ? 'Unable to import PDF' : 'Unable to import GeoTIFF',
        e instanceof Error ? e.message : 'Choose a georeferenced map.',
      )
    } finally {
      setImporting(false)
    }
  }
  async function open(page: FieldSheet) {
    try {
      if (!imageFile(page).exists)
        return Alert.alert('Missing image', 'Import the original map again, or remove this entry.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Remove', style: 'destructive', onPress: () => void remove(page) },
        ])
      await update((s) => ({ ...s, activeArea: undefined, basemap: { kind: 'pdf', id: page.id } }))
      show(page)
    } catch (e) {
      Alert.alert('Cannot open map', String(e))
    }
  }
  async function remove(page: FieldSheet) {
    try {
      await update((s) => ({
        ...s,
        sheets: s.sheets?.filter((row) => row.id !== page.id),
        basemap: s.basemap.kind === 'pdf' && s.basemap.id === page.id ? { kind: 'online' } : s.basemap,
      }))
      eraseSheet(page)
    } catch (e) {
      Alert.alert('Could not remove map', String(e))
    }
  }
  return { active, style, add, addTiff, tiff, open, remove, importing }
}
