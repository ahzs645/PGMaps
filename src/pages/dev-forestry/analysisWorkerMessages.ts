// The visibility analysis worker's messages. Apart from `types.ts` because they carry a `Blob`
// (an archive), which the core type check (scripts/core-typecheck) does not declare.
import type { AnalysisInput, AnalysisProgress, AnalysisResult, ReverseInput } from './types'
import type { ReverseViewshedResult } from './reverseViewshed'

export type AnalysisWorkerRequest =
  | {
      type: 'analyze'
      retainFor?: {
        rowId: string
        viewId: string
        landformId: string
        selected?: Record<string, string>
        origins?: Record<string, string>
        stationMode?: string
      }
      requestId: number
      input: AnalysisInput
      inspection?: { targetId: string; sampleIndex: number; stationIndex: number }
    }
  | { type: 'replay'; requestId: number; archive: Blob }
  | { type: 'reverse'; requestId: number; input: ReverseInput }

export type AnalysisWorkerResponse =
  | { type: 'progress'; requestId: number; progress: AnalysisProgress }
  | {
      type: 'result'
      requestId: number
      result: AnalysisResult
      archive?: Blob
      /** A replay's figures within `REPLAY_TOLERANCE_PP` of the archive's (`compareReplayFigures`). */
      replayMatches?: boolean
      /** The largest difference between a saved and a replayed percentage, in points. */
      replayMaxDeltaPp?: number
      /** What differs, each as "path: saved → replayed". */
      replayMismatches?: string[]
      /** The archive's `calcVersion`; null for an archive written before it was recorded. */
      replayCalcVersion?: number | null
      replayRowId?: string
    }
  | { type: 'reverse-result'; requestId: number; result: ReverseViewshedResult }
  | { type: 'error'; requestId: number; message: string }
