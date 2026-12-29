import { surfaceReader, type Surface } from './ground'
import { layerModel, solidOf, type LayerHole, type LayerModel, type Solid } from './layers'
import type { Barrier } from './spread'

export interface LayersRequest {
  holes: readonly LayerHole[]
  reach: number
  barriers: readonly Barrier[]
  surface: Surface | null
}
export interface LayersResult {
  model: LayerModel
  /** One for each layer. */
  solids: Solid[]
}

self.onmessage = ({ data }: MessageEvent<LayersRequest>) => {
  const model = layerModel(data.holes, data.reach, data.barriers, data.surface ? surfaceReader(data.surface) : null)
  self.postMessage({ model, solids: model.layers.map((layer) => solidOf(model, layer)) } satisfies LayersResult)
}
