/**
 * An input the page has been given (a geodatabase, a shapefile…), with its role and the layer and
 * fields chosen; the page's list of them is `avastEntriesAtom` (`state/web.ts`).
 */
import type { DetectedDataset, LayerInfo } from './gdal'
import { guessDensityFields, type CandidateFields, type DensityFields } from './inputs'

export type InputRole = 'candidates' | 'avast' | 'lidar'

export type InputEntry = {
  dataset: DetectedDataset
  role: InputRole
  status: 'reading' | 'ready' | 'error'
  error?: string
  layers: LayerInfo[]
  layer: string
  candidateFields: CandidateFields
  densityFields: DensityFields
}

const isPolygonLayer = (layer: LayerInfo) => !layer.geometryType || /polygon/i.test(layer.geometryType)

/** The layer to start from: AVAST's TimberAnalysis_Base, otherwise the first polygon layer. */
export function defaultLayer(role: InputRole, layers: LayerInfo[]): LayerInfo | undefined {
  const polygons = layers.filter(isPolygonLayer)
  if (role === 'avast') {
    return (
      polygons.find((layer) => layer.name === 'TimberAnalysis_Base') ??
      polygons.find((layer) => guessDensityFields(layer.fields.map((field) => field.name)).densityField) ??
      polygons[0]
    )
  }
  if (role === 'lidar')
    return (
      polygons.find((layer) => guessDensityFields(layer.fields.map((field) => field.name)).densityField) ?? polygons[0]
    )
  return polygons.find((layer) => !/area.?of.?interest/i.test(layer.name)) ?? polygons[0]
}
