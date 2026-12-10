import { useAtomValue } from '@effect/atom-react'
import { analysisAtom, type AnalysisState } from './state/analysis'

export type { AnalysisState }

/**
 * Every schedule's periods for the plan, from a worker (`state/analysis.ts`). Only what changes the
 * calculation starts a run: the area, the baseline, the blocks and the schedules, and the schedule
 * and year on the map. Reviews, stream crossings, the records asked for, the rationale and the
 * ground reads never do. While a run is going the last result stays on screen.
 */
export const usePlanAnalysis = (): AnalysisState => useAtomValue(analysisAtom)

/** The result to draw: the current one, or the last while the next is calculated. */
export const shownResult = (state: AnalysisState) =>
  state.status === 'ready' ? state.result : state.status === 'running' ? state.previous : undefined
