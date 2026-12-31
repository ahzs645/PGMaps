/**
 * The reader's choice of north for every bearing Field writes (settings, **Bearings**), kept in the app's state as
 * `bearingReference` and provided once round the map screen.
 */
import { createContext, useCallback, useContext } from 'react'
import { bearingLabel, type BearingReference, type Place } from './compass'

export const BearingReferenceContext = createContext<BearingReference>('true')

export function useBearingReference(): BearingReference {
  return useContext(BearingReferenceContext)
}

/**
 * Writes a true bearing in the chosen reference, with the declination at `place` (today's) for a magnetic one:
 * `label(47, { lat, lon })` is "047° T" or "031° M".
 */
export function useBearingLabel() {
  const reference = useBearingReference()
  return useCallback(
    (trueBearing: number, place: Place | null) => bearingLabel(trueBearing, reference, place, Date.now()),
    [reference],
  )
}
