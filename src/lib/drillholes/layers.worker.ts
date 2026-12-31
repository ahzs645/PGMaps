import { surfaceReader, type Surface } from './ground'
import { layerModel, solidOf, type LayerHole, type LayerModel, type Solid } from './layers'
import type { Fault } from './faults'
import type { Point } from './geometry'

export interface LayersRequest {
  holes: readonly LayerHole[]
  reach: number
  faults: readonly Fault[]
  /** The places to cover, where that is not the holes themselves. */
  over: readonly Point[] | null
  surface: Surface | null
}
export interface LayersResult {
  model: LayerModel
  /** One for each layer. */
  solids: Solid[]
}

self.onmessage = ({ data }: MessageEvent<LayersRequest>) => {
  const { holes, reach, faults, surface, over } = data
  const model = layerModel(holes, reach, faults, surface && surfaceReader(surface), over)
  self.postMessage({ model, solids: model.layers.map((layer) => solidOf(model, layer)) } satisfies LayersResult)
}
