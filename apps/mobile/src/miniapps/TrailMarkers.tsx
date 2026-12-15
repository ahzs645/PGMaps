import { Marker } from '@maplibre/maplibre-react-native'
import { Text, View } from 'react-native'
import { useTrailMarkers, type TrailCursor } from '@/components/map/useTrailCursor'
import type { TrailTrace } from '@/lib/mapApps/trailTerrain'

function Value({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <Text style={{ color: 'white', fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{value}</Text>
      <Text style={{ color: '#e4e4e7', fontSize: 10 }}>{label}</Text>
    </View>
  )
}
export function TrailMarkers({
  trace,
  controller,
  color,
}: {
  trace: TrailTrace
  controller: TrailCursor
  color: string
}) {
  const { start, finish, point, reading } = useTrailMarkers(trace, controller)
  const pin = { width: 14, height: 14, borderWidth: 2, borderColor: 'white', boxShadow: '0 1px 4px rgba(0,0,0,0.4)' }
  return (
    <>
      <Marker id="trail-start" lngLat={start} pointerEvents="none">
        <View accessibilityLabel="Trail start" style={{ ...pin, borderRadius: 7, backgroundColor: '#16a34a' }} />
      </Marker>
      <Marker id="trail-finish" lngLat={finish} pointerEvents="none">
        <View accessibilityLabel="Trail finish" style={{ ...pin, borderRadius: 3, backgroundColor: '#dc2626' }} />
      </Marker>
      {point && reading && (
        <Marker id="trail-profile-position" anchor="bottom" offset={[0, 8]} lngLat={point} pointerEvents="none">
          <View style={{ alignItems: 'center', gap: 5 }}>
            <View
              style={{
                flexDirection: 'row',
                gap: 12,
                paddingVertical: 6,
                paddingHorizontal: 10,
                borderRadius: 11,
                backgroundColor: 'rgba(20,20,24,0.91)',
              }}
            >
              {reading.elevation && <Value label="Elevation" value={reading.elevation} />}
              <Value label="Distance" value={reading.distance} />
            </View>
            <View
              accessibilityLabel="Trail profile position"
              style={{ ...pin, width: 16, height: 16, borderRadius: 8, borderWidth: 3, backgroundColor: color }}
            />
          </View>
        </Marker>
      )}
    </>
  )
}
