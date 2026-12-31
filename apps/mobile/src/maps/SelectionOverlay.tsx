import { routeNumber } from './transitDiagram'
import { above } from './layerOrder'
import { GeoJSONSource, Layer, Marker } from '@maplibre/maplibre-react-native'
import { useEffect, useRef, useState } from 'react'
import { Animated, Easing, StyleSheet, View } from 'react-native'
import { parcels } from '@/lib/mapApps/legend'
import { cameraFor } from '@/lib/mapApps/places'
import type { Workspace } from './useMapWorkspace'

// One short pulse on the native animation driver. No React renders per frame or repeating effects.
function Pulse({ color, center }: { color: string; center: { lat: number; lng: number } }) {
  const [done, setDone] = useState(false)
  const progress = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 680,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    animation.start(({ finished }) => {
      if (finished) setDone(true)
    })
    return () => animation.stop()
  }, [progress])
  if (done) return null
  return (
    <Marker id="selection-pulse" lngLat={[center.lng, center.lat]}>
      <View pointerEvents="none" style={styles.marker}>
        <Animated.View
          style={[
            styles.ring,
            {
              borderColor: color,
              opacity: progress.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 0.95, 0] }),
              transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.32, 1] }) }],
            },
          ]}
        />
      </View>
    </Marker>
  )
}

export function SelectionOverlay({ w, reduced, drawing }: { w: Workspace; reduced: boolean; drawing: boolean }) {
  const p = w.highlight
  if (w.inField || !p?.geometry) return null
  // Highlight the same offset lanes in TransitLayers. Overlaying the raw
  // trip here would draw a second path through the middle of the diagram.
  if (w.features?.transit?.rows.has(routeNumber(p) ?? '')) return null
  const g = p.geometry
  const color =
    w.app.id === 'parcelmap' ? parcels.selected.color : w.colourChoice?.kind === 'trail' ? '#e16b16' : '#1467bd'
  const center = cameraFor(g)
  // The native press handler ranks an entire source by its highest layer,
  // including filtered-out circles. Keep all five layers in the same band.
  const ceiling = g.type === 'Point' || g.type === 'MultiPoint' ? above.pins : above.reference
  const selectedLine: ['!=', ['geometry-type'], 'Point'] = ['!=', ['geometry-type'], 'Point']
  return (
    <>
      <GeoJSONSource key={ceiling} id="selected-result" data={g} onPress={drawing ? undefined : () => w.inspect(p)}>
        <Layer
          beforeId={ceiling}
          type="fill"
          id="selection-area"
          filter={['==', ['geometry-type'], 'Polygon']}
          paint={{ 'fill-color': color, 'fill-opacity': 0.12 }}
        />
        <Layer
          beforeId={ceiling}
          type="line"
          id="selection-casing"
          filter={selectedLine}
          paint={{ 'line-color': '#fff', 'line-width': 6, 'line-opacity': 0.95 }}
        />
        <Layer
          beforeId={ceiling}
          type="line"
          id="selection-edge"
          filter={selectedLine}
          paint={{ 'line-color': color, 'line-width': 3 }}
        />
        <Layer
          beforeId={ceiling}
          type="circle"
          id="result-highlight"
          filter={['==', ['geometry-type'], 'Point']}
          paint={{
            'circle-radius': 11,
            'circle-color': color,
            'circle-stroke-color': '#fff',
            'circle-stroke-width': 3,
          }}
        />
        <Layer
          beforeId={ceiling}
          type="circle"
          id="result-centre"
          filter={['==', ['geometry-type'], 'Point']}
          paint={{ 'circle-radius': 4, 'circle-color': '#fff' }}
        />
      </GeoJSONSource>
      {center && !reduced && w.colourChoice?.kind !== 'trail' ? (
        <Pulse key={center.lng + ',' + center.lat + ':' + w.selectionId} center={center} color={color} />
      ) : null}
    </>
  )
}
const styles = StyleSheet.create({
  marker: { width: 62, height: 62, justifyContent: 'center', alignItems: 'center' },
  ring: { width: 58, height: 58, borderRadius: 29, borderWidth: 3, backgroundColor: 'rgba(255,255,255,0.2)' },
})
