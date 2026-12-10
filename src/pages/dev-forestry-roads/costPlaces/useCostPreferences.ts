import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { costPreferencesAtom } from '../state/preferences'
import type { CostPreferences } from './costPreferences'

/**
 * The person's cost preferences in this browser (`costPreferencesAtom`). Every reader shares one
 * atom, so the cost dialog and the references dialog see an edit at once. Storage can be missing or
 * refuse (a private window): the preferences then live for the session only and the page still works.
 */
export function useCostPreferences(): [CostPreferences, (next: CostPreferences) => void] {
  return [useAtomValue(costPreferencesAtom), useAtomSet(costPreferencesAtom)]
}
