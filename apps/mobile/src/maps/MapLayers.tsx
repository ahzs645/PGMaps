import { GeoJSONSource, Layer, VectorSource } from '@maplibre/maplibre-react-native'
import { ONLINE_LABEL_FONT } from '../basemap/styles'
import { ProjectLayers } from '../projects/ProjectLayers'
import type { Workspace } from './useMapWorkspace'

/** The geometry stays in a single native source throughout pan, zoom and filter edits. */
export function MapLayers({ workspace: w, labels }: { workspace: Workspace; labels: boolean }) {
  const color = w.paint
  const clusters = labels && !w.individualPoints
  if (w.inField) return null
  if (w.projectFrame) return <ProjectLayers frame={w.projectFrame} />
  if (w.shown === 'parcelmap')
    return (
      <VectorSource
        id="candidate-parcels"
        url="pmtiles://https://data.map.ahmad.sh/bc/parcelmap/v1/public-land-candidates.pmtiles"
        onPress={(event) => {
          const feature = event.nativeEvent.features[0]
          const p = feature?.properties
          if (!p) return
          w.inspect({
            title: 'Parcel ' + (p.PID ?? feature.id ?? ''),
            layer: 'ParcelMap',
            geometry: feature.geometry,
            detail: [
              'Owner category · ' + (p.OWNER_TYPE ?? 'Unknown'),
              p.REGIONAL_DISTRICT,
              p.PARCEL_CLASS,
              p.PARCEL_STATUS,
              'Research only · verify ownership and access.',
            ].filter(Boolean),
          })
        }}
      >
        <Layer
          id="candidates-fill"
          type="fill"
          source-layer="candidate_parcels"
          paint={{ 'fill-color': '#0f766e', 'fill-opacity': 0.48, 'fill-outline-color': '#115e59' }}
        />
      </VectorSource>
    )
  return (
    <>
      <GeoJSONSource
        id="map-results"
        data={w.features.shapes}
        onPress={(event) => {
          const feature = event.nativeEvent.features[0]
          const row = w.results[feature?.properties?.row]
          if (row) w.inspect(row)
        }}
      >
        <Layer
          id="map-areas"
          type="fill"
          filter={['==', ['geometry-type'], 'Polygon']}
          paint={{ 'fill-color': color, 'fill-opacity': 0.58, 'fill-outline-color': color }}
        />
        <Layer
          id="map-lines"
          type="line"
          filter={['==', ['geometry-type'], 'LineString']}
          paint={{ 'line-color': color, 'line-width': 3, 'line-opacity': 0.85 }}
        />
      </GeoJSONSource>
      {/* MapLibre freezes layer IDs. Rebuild the point source when its cluster and label support changes. */}
      <GeoJSONSource
        key={clusters ? 'clusters' : 'points'}
        id="map-point-results"
        data={w.features.points}
        cluster={clusters}
        clusterRadius={32}
        clusterMaxZoom={14}
        onPress={(event) => {
          const feature = event.nativeEvent.features[0]
          if (feature?.properties?.cluster && feature.geometry.type === 'Point') {
            const [lng, lat] = feature.geometry.coordinates
            w.expandCluster(lng, lat)
            return
          }
          const row = w.results[feature?.properties?.row]
          if (row) w.inspect(row)
        }}
      >
        <Layer
          id="result-clusters"
          type="circle"
          filter={['has', 'point_count']}
          paint={{
            'circle-color': '#17599a',
            'circle-stroke-width': 1.5,
            'circle-stroke-color': '#ffffff',
            'circle-radius': ['step', ['get', 'point_count'], 12, 10, 15, 100, 18],
          }}
        />
        <Layer
          id="map-points"
          type="circle"
          filter={['!', ['has', 'point_count']]}
          paint={{
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 12, 5, 16, 8],
            'circle-color': color,
            'circle-stroke-width': 1,
            'circle-stroke-color': '#ffffff',
          }}
        />
        {clusters ? (
          <Layer
            id="result-counts"
            type="symbol"
            filter={['has', 'point_count']}
            layout={{
              'text-field': ['to-string', ['get', 'point_count_abbreviated']],
              'text-font': ONLINE_LABEL_FONT,
              'text-size': 12,
              'text-allow-overlap': true,
            }}
            paint={{ 'text-color': '#ffffff' }}
          />
        ) : null}
      </GeoJSONSource>
    </>
  )
}
