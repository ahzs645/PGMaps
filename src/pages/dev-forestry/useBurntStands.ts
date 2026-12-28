/** Reads the recent fire perimeters round the road view's eye, only while *Burnt stands* asks for them. */
import { useEffect, useState } from 'react'

import { fetchFirePerimeters } from './bcWildfire'
import { sceneCoverTiles } from './bcVegetationInventory'
import { burntStands, type BurntStands } from './burntStands'
import { BURNT_RECENT_YEARS } from './sceneCover'
import { metersPerDegree } from './visibility'

/** Read again once the eye has gone about this far, well inside the margin the read has past the drawn stand. */
const STEP_DEGREES = 0.05
const MARGIN_METERS = 4_000

export type BurntStandsRead = {
  burnt: BurntStands | null
  /** What was found, or what the picture leaves out; null while nothing is asked for. */
  note: string | null
}
const NONE: BurntStandsRead = { burnt: null, note: null }
const READING: BurntStandsRead = { burnt: null, note: 'Reading fire perimeters…' }

export function useBurntStands(
  eye: { lng: number; lat: number } | null,
  { active, year, radiusMeters }: { active: boolean; year: number; radiusMeters: number },
): BurntStandsRead {
  const [read, setRead] = useState<BurntStandsRead & { key: string }>({ ...NONE, key: '' })
  const lng = eye ? Math.round(eye.lng / STEP_DEGREES) * STEP_DEGREES : null
  const lat = eye ? Math.round(eye.lat / STEP_DEGREES) * STEP_DEGREES : null
  const key =
    active && lng !== null && lat !== null ? `${lng.toFixed(2)},${lat.toFixed(2)},${year},${radiusMeters}` : ''
  useEffect(() => {
    if (!key || lng === null || lat === null) return
    const stop = new AbortController()
    const scale = metersPerDegree(lat)
    const reach = radiusMeters + MARGIN_METERS
    const box: [number, number, number, number] = [
      lng - reach / scale.lng,
      lat - reach / scale.lat,
      lng + reach / scale.lng,
      lat + reach / scale.lat,
    ]
    const tiles = sceneCoverTiles(box)
    void fetchFirePerimeters(tiles, year - BURNT_RECENT_YEARS + 1, { signal: stop.signal }).then((answer) => {
      if (stop.signal.aborted) return
      const missing = tiles.length - answer.complete.length
      const burnt = burntStands(answer.fires, box, year)
      setRead({
        key,
        burnt,
        note: missing
          ? `Fire perimeters could not be read for ${missing} of ${tiles.length} areas nearby; trees there may be drawn alive.`
          : burnt
            ? null
            : `No mapped wildfire of the ${BURNT_RECENT_YEARS} years to ${year} is near this road.`,
      })
    })
    return () => stop.abort()
  }, [key, lng, lat, year, radiusMeters])
  if (!key) return NONE
  return read.key === key ? read : READING
}
