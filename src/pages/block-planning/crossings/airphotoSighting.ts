/** An air photo frame the reviewer marked, as a crossing sighting (no DOM, no network). */
import type { ShownAirphoto } from '@/components/airphotos/AirphotoYears'
import type { CrossingSighting, SightingState } from './dating'

const ROTATION_NOTES: Record<ShownAirphoto['rotationSource'], string> = {
  digital: 'turned by fly’s mapping for digital frames',
  roll: 'turned by fly’s measured rotation for the roll',
  chosen: 'turned by the reviewer to match the map',
}

/** The frame as the sighting names it: its tag and the catalogue's id, enough to open it again. */
export const airphotoReference = (shown: ShownAirphoto) => `${shown.hit.frame.tag} (AIRP_ID ${shown.hit.frame.id})`

/** The reviewer's mark on a frame as a sighting: the frame's day, its pixel, and how the point was found in it. */
export function airphotoSighting(shown: ShownAirphoto, state: SightingState): CrossingSighting {
  const f = shown.hit.frame
  const sighting: CrossingSighting = {
    source: 'air-photo',
    date: f.date,
    state,
    reference: airphotoReference(shown),
    note: `${f.scale || f.media}; the point placed on the frame’s footprint estimated from its catalogued scale on flat ground (fly’s method), the picture ${ROTATION_NOTES[shown.rotationSource]}.`,
  }
  if (shown.pixelM && shown.pixelM > 0) sighting.resolutionM = Math.round(shown.pixelM * 10) / 10
  return sighting
}
