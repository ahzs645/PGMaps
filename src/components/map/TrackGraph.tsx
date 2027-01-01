import { useMemo } from 'react'
import { ProfilePlot, type ProfileReading } from '../../../vendor/graph-kit/src/react/ProfilePlot'
import { formatClock, formatHeight, formatSpeed, formatTrackDistance } from '@/lib/activity/format'
import type { DistanceUnits } from '@/lib/activity/trackStats'

type Props = {
  /** Values at equal steps from 0 to `span` (`ActivityStats.series`). */
  values: number[]
  /** Metres for a distance axis, milliseconds for a time axis. */
  span: number
  x: 'distance' | 'time'
  quantity: 'elevation' | 'speed'
  units: DistanceUnits
  dark?: boolean
  color?: string
}

/**
 * A recorded track's elevation by distance or speed by time, with a cursor that reads a value. The sibling of
 * `TrailProfile` for a track: it draws any series of `activityStats`, in metric or imperial units, and has
 * no map scrub. Field shows it through `TrackGraphDOM`; the web's field notes show it directly.
 */
export function TrackGraph({ values, span, x, quantity, units, dark, color }: Props) {
  const points = useMemo(
    () => values.map((y, i) => ({ x: (span * i) / Math.max(1, values.length - 1), y })),
    [values, span],
  )
  if (values.length < 2 || !(span > 0)) return null
  const speed = quantity === 'speed'
  const high = Math.max(...values)
  const ink = color ?? (speed ? (dark ? '#7cc4ff' : '#1d6fb8') : dark ? '#73d990' : '#268246')
  const value = (v: number) => (speed ? formatSpeed(v, units) : formatHeight(v, units))
  const along = (at: number) => (x === 'time' ? formatClock(at) : formatTrackDistance(at, units))
  const title = speed ? 'Speed' : 'Elevation'
  function describe(at: ProfileReading | null) {
    if (at) return along(at.x) + ' · ' + value(at.y ?? 0)
    return speed ? 'Top ' + value(high) : value(Math.min(...values)) + ' – ' + value(high)
  }
  return (
    <div style={{ width: '100%', fontFamily: 'system-ui,sans-serif', color: dark ? '#bfd0c9' : '#496458' }}>
      <ProfilePlot
        label={title + (x === 'time' ? ' by time' : ' by distance')}
        title={title}
        points={points}
        color={ink}
        domain={speed ? [0, high] : undefined}
        touchAction="none"
        formatX={along}
        describe={describe}
      />
    </div>
  )
}
