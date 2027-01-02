import type { PlacedStreet } from '../types'
import { fitProfile, type StreetProfile } from './profile'

/** Preserve each street's name and centreline. A failed fit cancels the whole operation. */
export function applyStreetProfile(
  streets: PlacedStreet[],
  profile: StreetProfile,
  target: number | 'all',
  fit: boolean,
): PlacedStreet[] | null {
  if (!profile.bands.length) return null
  const placements = [...streets]
  for (const [index, { corridor, profile: current }] of streets.entries()) {
    if (target !== 'all' && index !== target) continue
    const next = { ...profile, name: current.name }
    if (fit) {
      next.width = current.width
      const bands = fitProfile(next)
      if (!bands) return null
      next.bands = bands
    }
    placements[index] = { corridor, profile: next }
  }
  return placements
}
