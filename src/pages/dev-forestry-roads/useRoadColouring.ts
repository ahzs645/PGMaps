/**
 * The one road-colouring value for the whole page (`roadColouring.ts`): the plan's map settings,
 * the cost dialog's **Colour road by this** and Save & export's Map PDF options all read and write
 * it, so the plan and the printed map never disagree. Kept in this browser, never in the project.
 * The value is `roadColouringAtom` (`state/preferences.ts`), in the designer's registry.
 */
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import type { RoadColouring } from './roadColouring'
import { roadColouringAtom } from './state/preferences'

/** Replace the settings, or change them from the current ones. */
export type SetRoadColouring = (next: RoadColouring | ((previous: RoadColouring) => RoadColouring)) => void

/** The page's road colouring and its setter. */
export function useRoadColouring(): [RoadColouring, SetRoadColouring] {
  return [useAtomValue(roadColouringAtom), useAtomSet(roadColouringAtom)]
}
