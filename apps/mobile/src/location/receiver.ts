import type { Fix } from './useLocation'
import { validLocation } from '@/lib/fieldNotes/notebook'
/** A user-supplied TLS WebSocket bridge sends GPSD TPV reports, one JSON message per fix.
 * https://gpsd.gitlab.io/gpsd/gpsd_json.html — accuracy is reported, never inferred from DOP. */
export function receiverFix(message: unknown, now: number): Fix | null {
  if (typeof message !== 'string' || message.length > 16384) return null
  try {
    const v = JSON.parse(message)
    const at = typeof v.time === 'string' ? Date.parse(v.time) : NaN
    if (
      v.class !== 'TPV' ||
      ![2, 3].includes(v.mode) ||
      !validLocation([v.lon, v.lat]) ||
      !Number.isFinite(at) ||
      now - at > 15000 ||
      at > now + 1000
    )
      return null
    const radius = Number.isFinite(v.eph)
      ? v.eph
      : [v.epx, v.epy].every((n) => Number.isFinite(n) && n >= 0)
        ? Math.hypot(v.epx, v.epy)
        : null
    if (radius == null || radius < 0 || radius > 25) return null
    return {
      lon: v.lon,
      lat: v.lat,
      at,
      accuracyM: radius,
      altitudeM: v.mode === 3 && Number.isFinite(v.altMSL) ? v.altMSL : undefined,
    }
  } catch {
    return null
  }
}
