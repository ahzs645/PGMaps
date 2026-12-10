/**
 * The sightlines the plan draws, handed from the Sight distance section to the plan
 * (`planSightlinesAtom`, `state/session.ts`). The section computes them only while it is open, so it
 * publishes them and clears them when it closes; the plan reads them without the page threading a
 * prop through the sidebar.
 */
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { planSightlinesAtom } from './state/session'

/** Sets the sightlines the plan draws (null clears them). */
export const usePlanSightlinesSetter = () => useAtomSet(planSightlinesAtom)

/** The sightlines to draw on the plan, or null when the Sight distance section is closed or hides them. */
export const usePlanSightlines = () => useAtomValue(planSightlinesAtom)
