import { memo } from 'react'
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import { WINTER_RANGE_SOURCE_COLOR } from '@/maps/pgdata/warsData'
import { above } from './layerOrder'
export const WinterRangeLayer = memo(function WinterRangeLayer({
  overlay,
}: {
  overlay: { uri: string; show: boolean }
}) {
  const visibility = overlay.show ? 'visible' : 'none'
  return (
    <GeoJSONSource id="wars-winter-range" data={overlay.uri}>
      <Layer
        type="fill"
        id="wars-range-fill"
        beforeId={above.shapes}
        layout={{ visibility }}
        paint={{ 'fill-color': WINTER_RANGE_SOURCE_COLOR, 'fill-opacity': 0.28 }}
      />
      <Layer
        type="line"
        id="wars-range-lines"
        beforeId={above.shapes}
        layout={{ visibility }}
        paint={{ 'line-color': WINTER_RANGE_SOURCE_COLOR, 'line-opacity': 0.85, 'line-width': 1 }}
      />
    </GeoJSONSource>
  )
})
