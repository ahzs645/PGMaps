import type { GeoJSONSourceRef } from '@maplibre/maplibre-react-native'
import type { Workspace } from './useMapWorkspace'

type Source = Pick<GeoJSONSourceRef, 'getClusterExpansionZoom' | 'getClusterLeaves'>
type Press = { nativeEvent: { features: GeoJSON.Feature[] }; stopPropagation(): void }

export function pressCluster(
  event: Press,
  source: Source | null | undefined,
  expand: Workspace['expandCluster'],
  inspectPlaces: boolean,
) {
  const feature = event.nativeEvent.features[0]
  if (!feature?.properties?.cluster || feature.geometry.type !== 'Point') return false
  // A bubbled map tap would cancel the pending expansion as a new gesture.
  event.stopPropagation()
  const [lng, lat] = feature.geometry.coordinates
  const { cluster_id: id, point_count: count } = feature.properties
  const cluster = Number.isInteger(id) ? source : undefined
  // Only small place clusters need individual rows to detect overlapping pins.
  const leaves = inspectPlaces && count > 1 && count <= 100 ? cluster?.getClusterLeaves(id, count, 0) : undefined
  void expand(lng, lat, cluster?.getClusterExpansionZoom(id), leaves)
  return true
}
