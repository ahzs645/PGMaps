import type { AppState } from '../storage/state'

export * from '@/lib/fieldNotes/fieldSheets'

export function selectedSheet(state: AppState | null) {
  const choice = state?.basemap
  if (!state || state.activeArea || choice?.kind !== 'pdf') return
  return state.sheets?.find((s) => s.id === choice.id)
}
