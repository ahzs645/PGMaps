/**
 * The phone's compass heading, true north, for the map: subscribed through `expo-location`'s
 * `watchHeadingAsync` only while `enabled` and the app is in the foreground, so the compass is off while the map
 * is not on screen. A platform true heading is used as it is; without one (`trueHeading` −1) the magnetic heading
 * is corrected by the WMM2025 declination at the last known place. Readings are smoothed across north and sent on
 * at most ten times a second (`createHeadingTracker` in `compass.ts`). The platform sends a reading only when the
 * heading changes, so a timer keeps easing towards the last one, and sends a heading the throttle held back, until
 * the beam rests where the phone stopped.
 */
import * as Location from 'expo-location'
import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { createHeadingTracker, trueHeadingOf, type HeadingSource, type HeadingStep, type Place } from './compass'

export interface DeviceHeading {
  /** Degrees clockwise from true north, or `null` before a reading (or on a phone with no compass). */
  heading: number | null
  /** The platform's calibration level, 0 (none) to 3 (within about 20°). */
  accuracy: number | null
  source: HeadingSource | null
}

const NONE: DeviceHeading = { heading: null, accuracy: null, source: null }

function useForeground() {
  const [active, setActive] = useState(AppState.currentState === 'active')
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'))
    return () => sub.remove()
  }, [])
  return active
}

export function useDeviceHeading({ enabled, place }: { enabled: boolean; place: Place | null }): DeviceHeading {
  const foreground = useForeground()
  const on = enabled && foreground
  const [value, setValue] = useState<DeviceHeading>(NONE)
  // The latest place, read by the subscription without restarting it on every fix.
  const where = useRef(place)
  useEffect(() => {
    where.current = place
  }, [place])

  useEffect(() => {
    if (!on) return
    let cancelled = false
    let subscription: Location.LocationSubscription | null = null
    const tracker = createHeadingTracker()
    let source: HeadingSource | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const apply = ({ send, wakeIn }: HeadingStep) => {
      if (send) setValue({ heading: send.heading, accuracy: send.accuracy, source })
      clearTimeout(timer)
      timer =
        wakeIn === null
          ? undefined
          : setTimeout(() => {
              if (!cancelled) apply(tracker.tick(Date.now()))
            }, wakeIn)
    }
    void Location.watchHeadingAsync(
      (reading) => {
        if (cancelled) return
        const now = Date.now()
        const heading = trueHeadingOf(reading, where.current, now)
        if (!heading) return
        source = heading.source
        apply(tracker.read(heading.heading, reading.accuracy, now))
      },
      () => {
        // A phone without a compass, or one the system will not read: no heading, nothing to show.
      },
    )
      .then((sub) => {
        if (cancelled) sub.remove()
        else subscription = sub
      })
      .catch(() => {})
    return () => {
      cancelled = true
      clearTimeout(timer)
      subscription?.remove()
      setValue(NONE)
    }
  }, [on])

  return on ? value : NONE
}
