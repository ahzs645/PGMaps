import { useMemo } from 'react'
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import { accuracyRing, type Fix } from '../location/useLocation'

export function PositionLayer(props: { fix: Fix | null }) {
  const position = useMemo<GeoJSON.FeatureCollection>(() => {
    const fix = props.fix
    if (!fix) return { type: 'FeatureCollection', features: [] }
    return {
      type: 'FeatureCollection',
      features: [
        ...(fix.accuracyM
          ? [
              {
                type: 'Feature' as const,
                properties: { kind: 'accuracy' },
                geometry: { type: 'Polygon' as const, coordinates: [accuracyRing(fix.lon, fix.lat, fix.accuracyM)] },
              },
            ]
          : []),
        { type: 'Feature', properties: { kind: 'fix' }, geometry: { type: 'Point', coordinates: [fix.lon, fix.lat] } },
      ],
    }
  }, [props.fix])
  return (
    <GeoJSONSource id="position" data={position}>
      <Layer
        type="fill"
        id="position-accuracy"
        filter={['==', ['get', 'kind'], 'accuracy']}
        paint={{ 'fill-color': '#2a7de1', 'fill-opacity': 0.15, 'fill-outline-color': '#2a7de1' }}
      />
      <Layer
        type="circle"
        id="position-dot"
        filter={['==', ['get', 'kind'], 'fix']}
        paint={{
          'circle-radius': 7,
          'circle-color': '#2a7de1',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2.5,
        }}
      />
    </GeoJSONSource>
  )
}
