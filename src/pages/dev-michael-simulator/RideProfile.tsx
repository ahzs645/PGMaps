import { memo, useMemo, useSyncExternalStore } from 'react'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import type { TrailCursor } from '@/components/map/useTrailCursor'
import { ProfilePlot, type ProfileReading } from '../../../vendor/graph-kit/src/react/ProfilePlot'
import { clockText } from './core/route'
import { miles, placeOnRide, profileForRide, rideLength } from './core/tripProfile'
import type { Elevations } from './state/trip'

type Props = { cursor: TrailCursor; grid: Elevations; jump: (time: number) => void }
const elevation = (value: number | null) => (value === null ? '' : Math.round(value / 10) * 10 + ' m')

/** Only the marker and graph subscribe to pointer motion. A deliberate
 * release on the graph (or Enter at a cursor) synchronises the player. */
export const ProfileMarker = memo(function ProfileMarker({ cursor }: { cursor: TrailCursor }) {
  const current = useSyncExternalStore(cursor.subscribe, cursor.read)
  if (!current) return null
  const { loc } = placeOnRide(current.fraction * rideLength)
  return (
    <MapMarker longitude={loc.lng} latitude={loc.lat}>
      <MarkerContent className="pointer-events-none">
        <div className="ms-height-pin" />
      </MarkerContent>
    </MapMarker>
  )
})

const Ground = memo(function Ground({ grid, cursor, jump }: Props) {
  const points = useMemo(() => profileForRide(grid.at), [grid])
  const describe = (at: ProfileReading | null) => {
    if (!at) return 'Select a point to seek'
    const { time } = placeOnRide(at.x)
    return clockText(time) + ' · ' + miles(at.x) + ' · ~' + elevation(at.y)
  }
  const preview = (reading: ProfileReading | null) => {
    void cursor.move(
      reading && { fraction: reading.fraction, distance: miles(reading.x), elevation: elevation(reading.y) },
    )
  }
  const go = () => {
    const at = cursor.read()
    if (at) jump(placeOnRide(at.fraction * rideLength).time)
  }
  return (
    <div
      className="ms-profile-chart"
      onPointerUp={(e) => {
        if (e.button === 0 && e.target instanceof Element && e.target.closest('svg[role=slider]')) go()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          go()
        }
      }}
    >
      <ProfilePlot
        points={points}
        label="Elevation on the reconstructed ride"
        color="#94dec8"
        height={75}
        formatX={miles}
        title="Elevation"
        describe={describe}
        onCursor={preview}
        touchAction="none"
      />
    </div>
  )
})

export function RideProfile({ distance, ...props }: Props & { distance: number }) {
  return (
    <section className="ms-profile" aria-label="Riding distance and elevation">
      <Ground {...props} />
      <div className="ms-profile-position" aria-hidden="true">
        <span style={{ left: (100 * distance) / rideLength + '%' }} />
      </div>
    </section>
  )
}
