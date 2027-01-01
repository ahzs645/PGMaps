/**
 * Shading areas by what the Drinking water map lists in them, on the website and in PGMaps Field. Kept free of DOM and
 * network access.
 *
 * Only Northern Health publishes a facility list, and the notice lists differ from one health authority to the next. An
 * area with nothing listed therefore says nothing about its water: it is left unshaded, never coloured as a zero.
 */
import type { WaterBoundaryLevel, WaterBoundarySource, WaterLayerMode } from './types'

/** What the map opens on: the points alone. The boundaries are the ones shown once the shading is turned on. */
export const DEFAULT_WATER_AREAS: { shown: boolean; source: WaterBoundarySource; level: WaterBoundaryLevel } = {
  shown: false,
  source: 'bcHealth',
  level: 'chsa',
}

const sources: Record<WaterBoundaryLevel, WaterBoundarySource> = {
  healthAuthority: 'bcHealth',
  hsda: 'bcHealth',
  lha: 'bcHealth',
  chsa: 'bcHealth',
  regionalDistrict: 'regionalDistrict',
  cd: 'census',
  csd: 'census',
  ct: 'census',
  da: 'census',
  majorWatershed: 'watershed',
  watershedGroup: 'watershed',
  assessmentWatershed: 'watershed',
  nrArea: 'nrAdmin',
  nrRegion: 'nrAdmin',
  nrDistrict: 'nrAdmin',
}
/** The areas a link names, or nothing where the website has no such boundaries. */
export function linkedWaterAreas(level: string | undefined) {
  if (!level || !Object.prototype.hasOwnProperty.call(sources, level)) return
  const known = level as WaterBoundaryLevel
  return { level: known, source: sources[known] }
}

export const WATER_AREA_RAMP = ['#a5dcfb', '#38bdf8', '#0369a1'] as const
export const WATER_AREA_PAINT = { opacity: 0.22, line: '#0284c7', width: 0.8, lineOpacity: 0.55 } as const

/** Pale for the fewest listed, dark for the most, and nothing for an area with none. */
export function waterAreaFill(
  max: number,
): [
  'interpolate',
  ['linear'],
  ['to-number', ['get', string], number],
  number,
  string,
  number,
  string,
  number,
  string,
  number,
  string,
] {
  const top = Math.max(1, max)
  const [low, middle, high] = WATER_AREA_RAMP
  // The clear stop is at none; one facility is already past the pale one.
  return [
    'interpolate',
    ['linear'],
    ['to-number', ['get', 'metricValue'], 0],
    0,
    'rgba(165, 220, 251, 0)',
    0.01,
    low,
    top * 0.5,
    middle,
    top,
    high,
  ]
}

/** What an unshaded area means in each view. */
export const WATER_AREA_NOTES: Record<WaterLayerMode, string> = {
  facilities: 'Facilities come from Northern Health’s list. An unshaded area has none on it.',
  samples: 'Samples come from Northern Health’s records. An unshaded area has none in them.',
  notices: 'An unshaded area has no notice on the lists read here, which may not name every one.',
}

/** Beyond this from its own town, a geocoded facility is in the wrong place (the furthest right one is 75 km away). */
const MISPLACED_KM = 150

/** A geocoder put some Kitimat facilities in Chilliwack. Such a place is never counted in the area it landed in. */
export function misplacedFacility(record: Record<string, unknown>) {
  const distance = Number(record.google_expected_city_distance_km)
  return Number.isFinite(distance) && distance > MISPLACED_KM
}
