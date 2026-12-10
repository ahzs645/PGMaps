import type { CandidateOverlay } from './overlay'
import type { Candidate, DensityFeature, GeometrySettings, Piece } from './types'
import type { VriFeature, VriPiece } from './vriFill'

export type AvastWorkerRequest =
  | {
      type: 'run'
      runId: number
      candidates: Candidate[]
      avast: DensityFeature[]
      lidar: DensityFeature[]
      settings: GeometrySettings
    }
  | { type: 'vri'; runId: number; candidates: Candidate[]; avastPieces: Piece[]; vri: VriFeature[]; minPieceHa: number }
  /** Stops the run with this id (any run without one). */
  | { type: 'cancel'; runId?: number }

export type AvastWorkerResponse =
  | { type: 'candidate'; runId: number; index: number; total: number; key: string; overlay: CandidateOverlay }
  | { type: 'done'; runId: number }
  | { type: 'cancelled'; runId: number }
  | { type: 'error'; runId: number; message: string }
  | { type: 'vri-candidate'; runId: number; index: number; total: number; key: string; pieces: VriPiece[] }

type WithoutRunId<T> = T extends unknown ? Omit<T, 'runId'> : never

/** A run or a fill as the state atoms ask for it; their worker connection adds its `runId`. */
export type AvastAsk = WithoutRunId<Exclude<AvastWorkerRequest, { type: 'cancel' }>>

/** The last reply of a run or a fill. */
export const isLastAvastReply = (reply: AvastWorkerResponse) =>
  reply.type === 'done' || reply.type === 'cancelled' || reply.type === 'error'
