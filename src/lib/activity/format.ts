/**
 * Activity statistics as text, in metric or imperial units, the same on the phone and the web.
 *
 * Pure: no DOM, React Native or network access.
 */
import { METRES_PER_MILE, type ActivityStats, type DistanceUnits } from './trackStats'

const METRES_PER_FOOT = 0.3048

/** `1:02:03` or `12:05`; "" for a value that is not a duration. */
export function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return ''
  const seconds = Math.floor(ms / 1000)
  const h = Math.floor(seconds / 3600)
  const m = Math.floor(seconds / 60) % 60
  const s = seconds % 60
  const two = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`
}

/** `12.34 km`, `850 m`, `3.21 mi` or `950 ft`. */
export function formatTrackDistance(metres: number, units: DistanceUnits): string {
  if (!Number.isFinite(metres)) return ''
  if (units === 'imperial') {
    const miles = metres / METRES_PER_MILE
    return miles >= 0.1 ? `${miles.toFixed(2)} mi` : `${Math.round(metres / METRES_PER_FOOT)} ft`
  }
  return metres >= 1000 ? `${(metres / 1000).toFixed(2)} km` : `${Math.round(metres)} m`
}

/** `850 m` or `2,789 ft`. */
export function formatHeight(metres: number, units: DistanceUnits): string {
  if (!Number.isFinite(metres)) return ''
  const value = Math.round(units === 'imperial' ? metres / METRES_PER_FOOT : metres)
  return value.toLocaleString('en-CA') + (units === 'imperial' ? ' ft' : ' m')
}

/** `4.3 km/h` or `2.7 mph`; "–" without a speed. */
export function formatSpeed(metresPerSecond: number | null, units: DistanceUnits): string {
  if (metresPerSecond == null || !Number.isFinite(metresPerSecond)) return '–'
  return units === 'imperial'
    ? `${((metresPerSecond * 3600) / METRES_PER_MILE).toFixed(1)} mph`
    : `${(metresPerSecond * 3.6).toFixed(1)} km/h`
}

/** `14:05 /km` or `22:40 /mi`; "–" without a pace. */
export function formatPace(secondsPerUnit: number | null, units: DistanceUnits): string {
  if (secondsPerUnit == null || !Number.isFinite(secondsPerUnit)) return '–'
  return formatClock(secondsPerUnit * 1000) + (units === 'imperial' ? ' /mi' : ' /km')
}

/**
 * The rows a statistics card shows, label then value, in reading order. Climb and descent are named with
 * their source, and are missing (never zero) when the track has no elevations.
 */
export function statsRows(stats: ActivityStats, autoPause = false): [label: string, value: string][] {
  const u = stats.units
  const rows: [string, string][] = autoPause
    ? [
        ['Moving time', formatClock(stats.movingMs)],
        ['Elapsed', formatClock(stats.elapsedMs)],
      ]
    : [
        ['Elapsed', formatClock(stats.elapsedMs)],
        ['Moving time', formatClock(stats.movingMs)],
      ]
  rows.push(['Distance', formatTrackDistance(stats.distanceM, u)])
  if (stats.currentSpeed != null) rows.push(['Speed now', formatSpeed(stats.currentSpeed, u)])
  rows.push(
    ['Average speed', formatSpeed(stats.averageSpeed, u)],
    ['Average pace', formatPace(stats.averagePace, u)],
    ['Top speed', formatSpeed(stats.maxSpeed, u)],
  )
  const e = stats.elevation
  if (e.source) {
    const from = { dem: ' (terrain model)', barometer: ' (barometer)', gps: ' (GPS, filtered)' }[e.source]
    rows.push(['Climb' + from, formatHeight(e.ascentM, u)], ['Descent' + from, formatHeight(e.descentM, u)])
  }
  return rows
}
