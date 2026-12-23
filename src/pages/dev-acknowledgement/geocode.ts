import { readTypedPlace } from '@/lib/geo/placeSearch'
import { organizations } from './organizations'
import type { BcGeocoderResponse, DroppedLocation, GeocodeResult } from './types'

const BC_GEOCODER_URL = 'https://geocoder.api.gov.bc.ca/addresses.json'
const MAX_MATCHES = 5

/** What was typed cannot be looked up; the message says what to change. */
export class AddressInputError extends Error {}

/** B.C. addresses, streets and communities matching a line, best first. Empty when nothing matches. */
export async function geocodeAddress(address: string, signal?: AbortSignal): Promise<GeocodeResult[]> {
  const params = new URLSearchParams({
    addressString: address,
    maxResults: String(MAX_MATCHES),
    interpolation: 'adaptive',
    echo: 'true',
    brief: 'false',
    autoComplete: 'false',
    setBack: '0',
    outputSRS: '4326',
  })

  const response = await fetch(`${BC_GEOCODER_URL}?${params.toString()}`, { signal })
  if (!response.ok) {
    throw new Error(`BC Address Geocoder returned ${response.status}`)
  }

  const data = (await response.json()) as BcGeocoderResponse
  const seen = new Set<string>()
  return (data.features ?? []).flatMap((feature): GeocodeResult[] => {
    const coordinates = feature.geometry?.coordinates
    const fullAddress = feature.properties?.fullAddress ?? address
    const matchPrecision = feature.properties?.matchPrecision ?? 'Unknown'
    // The whole province is the geocoder's way of saying it found nothing.
    if (!coordinates || coordinates.length < 2 || matchPrecision === 'PROVINCE' || seen.has(fullAddress)) return []
    seen.add(fullAddress)
    return [
      {
        fullAddress,
        longitude: coordinates[0],
        latitude: coordinates[1],
        score: feature.properties?.score ?? 0,
        matchPrecision,
        precisionPoints: feature.properties?.precisionPoints ?? 0,
        baseDataDate: data.baseDataDate ?? '',
        searchTimestamp: data.searchTimestamp ?? '',
      },
    ]
  })
}

/** An address, a place name, or coordinates (latitude and longitude, or a UTM zone, easting and northing). */
export async function findLocations(typed: string, signal?: AbortSignal): Promise<GeocodeResult[]> {
  const place = readTypedPlace(typed)
  if (place.kind === 'wrong') throw new AddressInputError(place.reason)
  if (place.kind === 'point') {
    const { lat: latitude, lng: longitude, name } = place.place
    return [{ ...locationFromCoordinates({ latitude, longitude, label: name }), matchPrecision: 'COORDINATE' }]
  }
  const sites = recordedSites(typed)
  const found = await geocodeAddress(typed, signal).catch((error: unknown) => {
    if (signal?.aborted || !sites.length) throw error
    return []
  })
  // A town typed by its name is the town; otherwise a campus or hall on record beats a street that sounds like it.
  const town = found.findIndex((match) => isTown(typed, match))
  return town >= 0 ? [found[town], ...found.filter((_, index) => index !== town)] : [...sites, ...found]
}

const words = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f’'.]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && word !== 'bc')

const isTown = (typed: string, { matchPrecision, fullAddress }: GeocodeResult) =>
  matchPrecision === 'LOCALITY' && words(typed).join(' ') === words(fullAddress).join(' ')

/** Campuses, halls and offices of the organizations on record: the address geocoder does not know their names. */
export function recordedSites(typed: string): GeocodeResult[] {
  const wanted = words(typed)
  if (!wanted.length || /^\d/.test(typed.trim())) return []
  return organizations
    .flatMap((org) => {
      const acronym = (org.name.match(/\p{Lu}/gu) ?? []).join('').toLowerCase()
      return org.campuses.flatMap((site) => {
        const known = new Set([...words(org.name), ...words(site.name), ...words(org.id), acronym])
        if (!wanted.every((word) => known.has(word))) return []
        return {
          ...locationFromCoordinates({ ...site, label: `${site.name}, ${org.name}` }),
          matchPrecision: 'RECORDED_SITE',
        }
      })
    })
    .sort((left, right) => words(left.fullAddress).length - words(right.fullAddress).length)
    .slice(0, MAX_MATCHES)
}

/** A whole community, held as one point in its middle. */
export const isTownMatch = ({ matchPrecision }: GeocodeResult) => matchPrecision === 'LOCALITY'

const EXACT = ['CIVIC_NUMBER', 'SITE', 'OCCUPANT', 'UNIT', 'COORDINATE', 'RECORDED_SITE']
export const isExactMatch = ({ matchPrecision }: GeocodeResult) =>
  EXACT.includes(matchPrecision) || matchPrecision.startsWith('Device') || matchPrecision === 'Map point'

/** The one match that plainly is what was typed, so nobody has to confirm it. Null where a person should choose. */
export function certainMatch(typed: string, matches: GeocodeResult[]): GeocodeResult | null {
  const [first, second] = matches
  if (!first) return null
  if (isTown(typed, first) || first.matchPrecision === 'COORDINATE') return first
  if (first.matchPrecision === 'RECORDED_SITE') {
    if (second?.matchPrecision !== 'RECORDED_SITE') return first
    // Of several, only one whose whole name was typed: "Kelowna City Hall", not West Kelowna's.
    const said = new Set([...words(typed), 'of', 'the'])
    return words(first.fullAddress).every((word) => said.has(word)) ? first : null
  }
  if (!isExactMatch(first) || first.score < 90) return null
  return second && isExactMatch(second) && first.score - second.score < 5 ? null : first
}

/** Nothing found resembles what was typed: the geocoder answers "Rogers Arena" with a mountain pass. */
export const isPoorMatch = (typed: string, match: GeocodeResult) =>
  match.score > 0 && match.score < 70 && !isTown(typed, match)

export function locationFromCoordinates({ latitude, longitude, label }: DroppedLocation): GeocodeResult {
  return {
    fullAddress: label ?? `Dropped map point (${latitude.toFixed(5)}, ${longitude.toFixed(5)})`,
    latitude,
    longitude,
    score: 0,
    matchPrecision: 'Map point',
    precisionPoints: 0,
    baseDataDate: '',
    searchTimestamp: new Date().toISOString(),
  }
}
