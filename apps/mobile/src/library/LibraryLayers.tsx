import { clusterRadius } from '@/lib/mapApps/clusters'
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import { useMemo } from 'react'
import type { LibraryMapData } from './mapData'

const EMPTY = JSON.stringify({ type: 'FeatureCollection', features: [] })

/**
 * A library list (or one item) on the Field map: one source for lines and areas, one clustered
 * source for points. Both stay mounted; a new list changes their data, and none shows as empty
 * collections, so the map never rebuilds a source or a layer (docs/agent-rules/map-layers.md).
 * Counts are drawn as circle sizes, not text: a local archive's style has no glyphs.
 */
export function LibraryLayers({ shown }: { shown: LibraryMapData | null }) {
  // MapLibre serialises object props on every render; hand it the same strings until the list changes.
  const points = useMemo(() => (shown ? JSON.stringify(shown.points) : EMPTY), [shown])
  const shapes = useMemo(() => (shown ? JSON.stringify(shown.shapes) : EMPTY), [shown])
  return (
    <>
      <GeoJSONSource id="library-shapes" data={shapes}>
        <Layer
          type="fill"
          id="library-area-fill"
          filter={['==', ['geometry-type'], 'Polygon']}
          paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': 0.18 }}
        />
        <Layer
          type="line"
          id="library-line-casing"
          paint={{ 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.9 }}
          layout={{ 'line-join': 'round', 'line-cap': 'round' }}
        />
        <Layer
          type="line"
          id="library-line"
          paint={{ 'line-color': ['get', 'color'], 'line-width': 3.5 }}
          layout={{ 'line-join': 'round', 'line-cap': 'round' }}
        />
      </GeoJSONSource>
      <GeoJSONSource id="library-points" data={points} cluster clusterRadius={clusterRadius} clusterMaxZoom={14}>
        <Layer
          type="circle"
          id="library-clusters"
          filter={['has', 'point_count']}
          paint={{
            'circle-color': '#495057',
            'circle-radius': ['step', ['get', 'point_count'], 11, 10, 15, 50, 19],
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
          }}
        />
        <Layer
          type="circle"
          id="library-points"
          filter={['!', ['has', 'point_count']]}
          paint={{
            'circle-color': ['get', 'color'],
            'circle-radius': 7,
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
          }}
        />
      </GeoJSONSource>
    </>
  )
}
