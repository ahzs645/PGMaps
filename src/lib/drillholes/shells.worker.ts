import type { GradeModel } from './estimate'
import { surfaceReader, type Surface } from './ground'
import { gradeField, shellOf, type Shell } from './shells'

export interface ShellsRequest {
  model: GradeModel
  /** The ground the estimate stays under, where it is known. */
  surface: Surface | null
  /** Which of the model's cut-offs, and the chances of it to draw a surface at. */
  cutoff: number
  levels: readonly number[]
}

self.onmessage = ({ data }: MessageEvent<ShellsRequest>) => {
  const field = gradeField(data.model, data.cutoff, data.surface ? surfaceReader(data.surface) : undefined)
  const shells = data.levels.map((least) => shellOf(field, least))
  self.postMessage(shells satisfies Shell[], {
    transfer: shells.flatMap(({ positions, normals, indices }) => [positions.buffer, normals.buffer, indices.buffer]),
  })
}
