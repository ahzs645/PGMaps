import { useMemo, useState } from 'react'
import { Alert } from 'react-native'
import { eraseSheet, imageFile, importSheets } from './importSheets'
import { boundsOf, type FieldSheet } from './sheets'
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
  const choice = state?.basemap
  const active =
    state && !state.activeArea && choice?.kind === 'pdf' ? state.sheets?.find((s) => s.id === choice.id) : undefined
  const style = useMemo(() => (active ? sheetStyle(imageFile(active).uri, active.corners) : undefined), [active])
  function show(page: FieldSheet) {
    close()
    haptic.done()
    setTimeout(() => map.current?.fit(boundsOf(page.corners)), 330)
  }
  async function add() {
    if (importing) return
    setImporting(true)
    try {
      const result = await importSheets((pages) =>
        update((s) => ({
          ...s,
          activeArea: undefined,
          sheets: [...pages, ...(s.sheets ?? [])],
          basemap: { kind: 'pdf', id: pages[0].id },
        })),
      )
      if (!result) return
      show(result.pages[0])
      if (result.notices.length || result.pages.length > 1)
        Alert.alert(
          result.pages.length + ' PDF map(s) stored',
          ['Select a page in Packs and basemaps.', ...result.notices].join('\n'),
        )
    } catch (e) {
      Alert.alert('Unable to import PDF', e instanceof Error ? e.message : 'Choose a georeferenced map PDF.')
    } finally {
      setImporting(false)
    }
  }
  async function open(page: FieldSheet) {
    try {
      if (!imageFile(page).exists)
        return Alert.alert('Missing image', 'Import the original PDF again, or remove this entry.', [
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
  return { active, style, add, open, remove, importing }
}
