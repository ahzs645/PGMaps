import { gradeModel, holdOut, type CompositeHole, type GradeModel, type HoldOut } from './estimate'

export interface EstimateRequest {
  holes: readonly CompositeHole[]
  reach: number
  cutoffs: readonly number[]
}
export interface EstimateResult {
  model: GradeModel
  /** One for each cut-off asked for. */
  checks: HoldOut[]
}

self.onmessage = ({ data }: MessageEvent<EstimateRequest>) => {
  const model = gradeModel(data.holes, data.reach, data.cutoffs)
  const result: EstimateResult = { model, checks: holdOut(data.holes, data.reach, data.cutoffs) }
  self.postMessage(result, { transfer: [model.cells.buffer] })
}
