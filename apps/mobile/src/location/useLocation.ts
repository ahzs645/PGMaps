/**
 * The phone's position while the app is open, with the accuracy the system reports. Background tracking
 * has its own opt-in permissions, task and journal.
 */
import * as Location from 'expo-location'
import { useEffect, useState } from 'react'

export interface Fix {
  lon: number
  lat: number
  /** Horizontal accuracy radius, metres (68% confidence on both platforms). */
  accuracyM: number | null
  at: number
  altitudeM?: number
}

export type LocationStatus = 'asking' | 'denied' | 'watching' | 'unavailable'

export function useLocation(): { status: LocationStatus; fix: Fix | null; message: string | null } {
  const [status, setStatus] = useState<LocationStatus>('asking')
  const [fix, setFix] = useState<Fix | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let subscription: Location.LocationSubscription | null = null
    let cancelled = false
    ;(async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync()
        if (cancelled) return
        if (permission.status !== 'granted') {
          setStatus('denied')
          setMessage('Location is off for PGMaps Field. You can still place observations by tapping the map.')
          return
        }
        subscription = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
          (p) =>
            setFix({
              lon: p.coords.longitude,
              lat: p.coords.latitude,
              accuracyM: p.coords.accuracy ?? null,
              altitudeM: p.coords.altitude ?? undefined,
              at: p.timestamp,
            }),
        )
        if (cancelled) subscription.remove()
        else setStatus('watching')
      } catch (error) {
        if (!cancelled) {
          setStatus('unavailable')
          setMessage(`Position is unavailable: ${(error as Error).message}`)
        }
      }
    })()
    return () => {
      cancelled = true
      subscription?.remove()
    }
  }, [])

  return { status, fix, message }
}

/** A circle of `radiusM` round a point, as a GeoJSON polygon ring (equirectangular; fine at GPS radii). */
export function accuracyRing(lon: number, lat: number, radiusM: number, steps = 48): [number, number][] {
  const dLat = radiusM / 111_194.93
  const dLon = dLat / Math.cos((lat * Math.PI) / 180)
  const ring: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI
    ring.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)])
  }
  return ring
}
