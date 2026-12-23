import { readTypedPlace } from '@/lib/geo/placeSearch'
import type { BcGeocoderResponse, DroppedLocation, GeocodeResult } from './types'

const BC_GEOCODER_URL = 'https://geocoder.api.gov.bc.ca/addresses.json'
const MAX_MATCHES = 5

/** What was typed cannot be looked up; the message says what to change. */
export class AddressInputError extends Error {}

function parseFaults(faults: unknown[] | undefined) {
  if (!faults) return []
  return faults.map((fault) => {
    if (typeof fault === 'string') return fault
    if (fault && typeof fault === 'object' && 'value' in fault) return String(fault.value)
    return String(fault)
  })
}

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
        faults: parseFaults(feature.properties?.faults),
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
  return geocodeAddress(typed, signal)
}

export function locationFromCoordinates({ latitude, longitude, label }: DroppedLocation): GeocodeResult {
  return {
    fullAddress: label ?? `Dropped map point (${latitude.toFixed(5)}, ${longitude.toFixed(5)})`,
    latitude,
    longitude,
    score: 0,
    matchPrecision: 'Map point',
    precisionPoints: 0,
    faults: [],
    baseDataDate: '',
    searchTimestamp: new Date().toISOString(),
  }
}
