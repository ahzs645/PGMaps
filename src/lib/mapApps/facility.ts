import type { Place } from './places'
import { distanceLabel } from './proximity'

// Older offline snapshots have a text summary only. Keep it visible when
// the dated findings that drive the Inspections tool are absent.
function legacyFacility(place: Place) {
  const heading = place.detail.findIndex((line) => line.startsWith('Hazard rating · '))
  const fields = place.detail.slice(0, heading < 0 ? 2 : heading)
  const category = fields.length > 1 ? fields[1] : fields[0] === 'Restaurant' ? fields[0] : undefined
  const address = fields[0] === category ? undefined : fields[0]
  const rating =
    place.dining?.rating ?? (heading >= 0 ? place.detail[heading].slice('Hazard rating · '.length) : undefined)
  const visits = place.facts?.inspections
  const legacy = visits?.length ? [] : place.detail.slice(heading < 0 ? 2 : heading + 1)
  return { address, category, rating, legacy }
}

export function facilityInfo(place: Place, km?: number) {
  const info = place.facts?.facility
    ? { ...place.facts.facility, rating: place.dining?.rating, legacy: [] }
    : legacyFacility(place)
  return {
    ...info,
    location: [info.address, km === undefined ? undefined : distanceLabel(km) + ' away'].filter(Boolean).join(' · '),
  }
}
