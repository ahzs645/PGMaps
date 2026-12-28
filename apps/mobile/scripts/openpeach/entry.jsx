import { View, Platform } from 'react-native'
import { MapLayers } from '../../src/maps/MapLayers'
import { countStyle, ONLINE_STYLE_URL } from '../../src/basemap/styles'
import { featuresFor } from '@/lib/mapApps/places'
import { fieldTransit } from '../../src/maps/transitDiagram'
export { transit } from '../../src/maps/local'
export { transitCamera } from '../../src/maps/TransitLayers'
export { TRANSIT_ASSIGNMENTS_PATH, GUIDE } from '@/maps/pgdata/transit/network'
export { hitPlaces } from '@/lib/mapApps/interaction'
export { readPhoneLink } from '@/lib/mapApps/links'
export const os = Platform.OS
export function fixture(results, places, chooseHits) {
  const transit = fieldTransit(results, places)
  const features = featuresFor(results).features.filter((f) => f.geometry.type === 'Point')
  const points = { type: 'FeatureCollection', features }
  return {
    shown: 'transit',
    app: { id: 'transit' },
    paint: ['get', 'color'],
    inField: false,
    boundary: { reference: {} },
    chooseHits,
    features: {
      transit,
      shapes: { type: 'FeatureCollection', features: [] },
      groups: [{ id: 'results', data: points }],
    },
  }
}
export default function Root({ workspace, camera, drawing = false, labels = true, offline = false }) {
  return (
    <View testID="layers">
      <MapLayers
        workspace={workspace}
        counts={countStyle(offline ? {} : ONLINE_STYLE_URL, false)}
        transitView={camera}
        styleRevision={1}
        labels={labels}
        drawing={drawing}
      />
    </View>
  )
}
