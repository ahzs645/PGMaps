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
  /** Height, metres; left out when the system marks it invalid (a negative vertical accuracy). */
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
        const watch = (mayShowUserSettingsDialog: boolean) =>
          Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.BestForNavigation,
              timeInterval: 1000,
              distanceInterval: 0,
              mayShowUserSettingsDialog,
            },
            (p) =>
              setFix({
                lon: p.coords.longitude,
                lat: p.coords.latitude,
                accuracyM: p.coords.accuracy ?? null,
                altitudeM: validAltitude(p.coords.altitude, p.coords.altitudeAccuracy),
                at: p.timestamp,
              }),
          )
        try {
          subscription = await watch(true)
        } catch (error) {
          // Android asks once to turn on Google's Location Accuracy. Declined, the GPS still gives fixes.
          if (cancelled || !declinedSettings(error)) throw error
          subscription = await watch(false)
        }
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

/**
 * Android's answer when the person declines the system's request to improve location accuracy
 * (expo-location's `LocationSettingsUnsatisfiedException`). Asking again without that request
 * still reaches the GPS.
 */
export function declinedSettings(error: unknown) {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown }
  return (
    (typeof code === 'string' && code.includes('SETTINGS_UNSATISFIED')) ||
    (typeof message === 'string' && message.includes('unsatisfied device settings'))
  )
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

/**
 * An altitude the system stands behind. Core Location gives a negative vertical accuracy, with an altitude of
 * 0, when it has no height (indoors, no vertical fix, the simulator); kept, that 0 m reads as a real height.
 */
export function validAltitude(altitude: number | null | undefined, accuracy: number | null | undefined) {
  return altitude != null && Number.isFinite(altitude) && !(accuracy != null && accuracy < 0) ? altitude : undefined
}
