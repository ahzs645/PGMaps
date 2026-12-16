import { useMemo, useSyncExternalStore } from 'react'
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import { STOP_ZOOM, STREET_ZOOM, transitScale } from '@/maps/pgdata/lib/transitiveBundling'
import type { countStyle } from '../basemap/styles'
import { above } from './layerOrder'
import { diagramStopRadius, laneOverlap, stopBorder, transitZoom, type FieldTransit } from './transitDiagram'

// Subscribe just the transit source. Camera events on other maps, and all
// pans within a zoom band, should never re-render the Field map.
export function transitCamera(initial: number) {
  let zoom = transitZoom(initial)
  const listeners = new Set<() => void>()
  return {
    snapshot: () => zoom,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    update(value: number) {
      const next = transitZoom(value)
      if (next === zoom) return
      zoom = next
      listeners.forEach((listener) => listener())
    },
  }
}

type Props = {
  network: FieldTransit
  camera: ReturnType<typeof transitCamera>
  selected?: string
  visibility: 'visible' | 'none'
  labels: boolean
  counts: ReturnType<typeof countStyle>
  choose?: (hits: { properties: { row: number } }[]) => void
}

export function TransitLayers({ network, camera, selected, visibility, labels, counts, choose }: Props) {
  const z = useSyncExternalStore(camera.subscribe, camera.snapshot, camera.snapshot)
  const data = useMemo(() => JSON.stringify(network.draw(z)), [network, z])
  const { width } = transitScale(z, 'auto')
  // The offsets in the source double every zoom. Keep the ink touching
  // between snapshots, even while a pinch gesture is still in progress.
  const stroke = (
    extra: number,
  ): ['interpolate', ['exponential', number], ['zoom'], number, number, number, number] => [
    'interpolate',
    ['exponential', 2],
    ['zoom'],
    z - 1,
    width / 2 + extra,
    z + 1,
    width * 2 + extra,
  ]
  const round = { visibility, 'line-cap': 'round', 'line-join': 'round' } as const
  const line: ['==', ['geometry-type'], 'LineString'] = ['==', ['geometry-type'], 'LineString']
  return (
    <GeoJSONSource
      id="transit-network"
      data={data}
      tolerance={0}
      onPress={choose ? (event) => choose(network.hits(event.nativeEvent.features)) : undefined}
    >
      <Layer
        id="transit-outline"
        beforeId={above.shapes}
        type="line"
        filter={line}
        layout={round}
        paint={{ 'line-width': stroke(2.4), 'line-color': '#ffffff' }}
      />
      <Layer
        id="transit-lanes"
        beforeId={above.shapes}
        type="line"
        filter={line}
        layout={round}
        paint={{
          'line-width': stroke(laneOverlap),
          'line-color': ['get', 'color'],
          'line-opacity': selected ? ['case', ['==', ['get', 'route'], selected], 1, 0.25] : 1,
        }}
      />
      <Layer
        id="transit-stops"
        beforeId={above.points}
        type="circle"
        minzoom={STOP_ZOOM}
        maxzoom={STREET_ZOOM}
        filter={['has', 'stop']}
        layout={{ visibility }}
        paint={{
          'circle-radius': diagramStopRadius(z),
          'circle-color': ['get', 'color'],
          'circle-stroke-width': stopBorder,
          'circle-stroke-color': '#ffffff',
        }}
      />
      <Layer
        id="transit-transfer"
        beforeId={above.points}
        type="circle"
        filter={['has', 'hub']}
        layout={{ visibility }}
        paint={{
          'circle-radius': 9,
          'circle-color': '#ffffff',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#162030',
        }}
      />
      <Layer
        id="transit-letters"
        beforeId={above.points}
        type="symbol"
        filter={['has', 'hub']}
        layout={{
          visibility: labels ? visibility : 'none',
          'text-field': ['get', 'letter'],
          'text-font': counts.font,
          'text-size': 12,
          'text-allow-overlap': true,
        }}
        paint={{ 'text-color': '#162030' }}
      />
      <Layer
        id="transit-numbers"
        beforeId={above.points}
        type="symbol"
        filter={['has', 'route']}
        layout={{
          visibility: labels ? visibility : 'none',
          'symbol-placement': 'line',
          'symbol-spacing': 310,
          'text-field': ['get', 'route'],
          'text-font': counts.font,
          'text-size': 13,
          'text-rotation-alignment': 'viewport',
          'text-padding': 12,
        }}
        paint={{ 'text-color': '#162030', 'text-halo-color': '#ffffff', 'text-halo-width': 2 }}
      />
    </GeoJSONSource>
  )
}
