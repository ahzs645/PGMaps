import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { useCallback, useMemo } from 'react'

import { useToolRegistry } from '@/lib/state/web/ToolState'
import {
  analysisChannelAtom,
  analysisRunAtom,
  analysisStateAtom,
  reverseRunAtom,
  reverseStateAtom,
  type AnalysisState,
  type ReverseState,
} from './state/analysis'
import type { AnalysisInput, AnalysisResult, ReverseInput } from './types'

export type { AnalysisState, ReverseState }

/**
 * The page's visibility analysis (`state/analysis.ts`): the forward and reverse runs on the one worker and their state.
 *
 * Forward and reverse runs share the worker, so starting one cancels the other: both are the same terrain fetch and
 * the same arithmetic, and running them at once only makes each slower. A run that is replaced before it answers is
 * settled as cancelled (`idle`): its worker is stopped and its replies dropped, and a forward run left `running`
 * would hold the road view and the batch tools. A forward run settles the last reverse result; a reverse run keeps a
 * forward result.
 */
export function useVisibilityAnalysis() {
  const state = useAtomValue(analysisStateAtom)
  const reverseState = useAtomValue(reverseStateAtom)
  const setRun = useAtomSet(analysisRunAtom)
  const setReverse = useAtomSet(reverseRunAtom)
  const registry = useToolRegistry()

  const run = useCallback(
    (input: AnalysisInput) => {
      setReverse(Atom.Reset)
      setRun(input)
    },
    [setRun, setReverse],
  )
  const runReverse = useCallback((input: ReverseInput) => setReverse(input), [setReverse])
  const cancel = useCallback(() => {
    registry.get(analysisChannelAtom).connection.stop()
    setRun(Atom.Reset)
    setReverse(Atom.Reset)
  }, [registry, setRun, setReverse])

  return useMemo(
    () => ({ state, reverseState, run, runReverse, cancel, reset: cancel }) as const,
    [state, reverseState, run, runReverse, cancel],
  )
}

export type AnalysisController = ReturnType<typeof useVisibilityAnalysis>
export type { AnalysisResult }
