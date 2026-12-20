import { haversineKm } from '../geo'

export type TrackSample = {
  t: number
  lon: number
  lat: number
  accuracy: number
  altitude: number | null
  /** Vertical accuracy and the receiver's speed, where the journal has them (`docs/activity-recording.md`). */
  altitudeAccuracy?: number | null
  speed?: number | null
}
export type RecordingSpan = { started: number; ended: number | null }

/** A paused journey is several track lines. Don't invent a straight line across the gap. */
export function trackSummary(rows: readonly TrackSample[], spans: readonly RecordingSpan[], now: number) {
  let elapsed = 0,
    km = 0,
    i = 0
  const legs: TrackSample[][] = []
  let isolated = 0
  for (const span of spans) {
    const end = span.ended ?? now
    elapsed += Math.max(0, end - span.started)
    const leg: TrackSample[] = []
    while (i < rows.length && rows[i].t <= end) {
      const next = rows[i++]
      if (next.t < span.started) continue
      const previous = leg.at(-1)
      if (previous) km += haversineKm(previous.lat, previous.lon, next.lat, next.lon)
      leg.push(next)
    }
    if (leg.length >= 2) legs.push(leg)
    else isolated += leg.length
  }
  const seconds = Math.floor(elapsed / 1000)
  const duration = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
  return { legs, km, elapsed, duration, last: rows.at(-1), isolated }
}
