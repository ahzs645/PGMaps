/**
 * One *Go to* box for a map: a typed coordinate (latitude and longitude, or a BC UTM zone, easting and
 * northing) read here, or an address or place name asked of the BC Address Geocoder. DOM-free: the
 * caller passes `fetch`, so the phone app can use it as it is.
 */
import { parseLatLon, parseUtm } from '@/pages/dev-forestry/viewCoordinates'

export const BC_GEOCODER_CREDIT = 'BC Address Geocoder, Province of British Columbia'

export interface FoundPlace {
  id: string
  name: string
  lng: number
  lat: number
  /** How closely the source places it: `ADDRESS`, `STREET`, `LOCALITY`…, or `COORDINATE` for a typed point. */
  precision: string
}

export type TypedPlace =
  | { kind: 'point'; place: FoundPlace }
  /** It reads as a coordinate but is not one; the reason says what to change. */
  | { kind: 'wrong'; reason: string }
  | { kind: 'name' }

/** "10 512345 5912345", "10U 512345mE 5912345mN", "UTM zone 10: 512,345 5,912,345". */
const UTM =
  /^(?:UTM\s*)?(?:ZONE\s*)?(\d{1,2})\s*[A-Z]?[\s:,]+([\d,]{6,9}(?:\.\d+)?)\s*(?:M?E)?[\s,;]+([\d,]{7,11}(?:\.\d+)?)\s*(?:M?N)?$/i

/** Two numbers with no street words: a coordinate, right or wrong. */
const LOOKS_NUMERIC = /^[\d\s.,;:+\-−°º'′’"″”NSEW]+$/i

/** What a typed line is: a point, a coordinate that cannot be read, or a name to look up. */
export function readTypedPlace(input: string): TypedPlace {
  const text = input.trim().replace(/−/g, '-')
  const utm = UTM.exec(text)
  const digits = text.match(/\d+(?:\.\d+)?/g) ?? []
  if (!utm && !(LOOKS_NUMERIC.test(text) && digits.length >= 2)) return { kind: 'name' }
  const parsed = utm ? parseUtm({ zone: Number(utm[1]), easting: utm[2], northing: utm[3] }) : parseLatLon(text)
  if (!parsed.ok) return { kind: 'wrong', reason: parsed.error }
  const { lng, lat } = parsed
  return {
    kind: 'point',
    place: { id: 'typed', name: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, lng, lat, precision: 'COORDINATE' },
  }
}

export type PlaceFetch = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

/** The zoom that fits how closely a place is known. */
export const placeZoom = ({ precision }: Pick<FoundPlace, 'precision'>) =>
  precision === 'LOCALITY' ? 12.5 : precision === 'PROVINCE' ? 5 : 15

/** BC addresses, streets and localities matching a name, best first. Throws a sentence a person can read. */
export async function searchBcPlaces(name: string, fetch: PlaceFetch, signal: AbortSignal): Promise<FoundPlace[]> {
  const query = new URLSearchParams({
    addressString: name,
    maxResults: '6',
    outputSRS: '4326',
    autoComplete: 'true',
    minScore: '40',
  })
  let body: unknown
  try {
    const response = await fetch(`https://geocoder.api.gov.bc.ca/addresses.json?${query}`, { signal })
    if (!response.ok) throw Error(String(response.status))
    body = await response.json()
  } catch {
    throw Error('The BC Address Geocoder did not answer. Try again, or type a latitude and longitude.')
  }
  const features = (body as { features?: unknown }).features
  if (!Array.isArray(features)) return []
  return features.flatMap((feature, index): FoundPlace[] => {
    const { geometry, properties } = feature as {
      geometry?: { coordinates?: unknown }
      properties?: { fullAddress?: unknown; matchPrecision?: unknown }
    }
    const [lng, lat] = Array.isArray(geometry?.coordinates) ? (geometry.coordinates as unknown[]) : []
    const label = properties?.fullAddress
    if (typeof lng !== 'number' || typeof lat !== 'number' || typeof label !== 'string') return []
    const precision = String(properties?.matchPrecision ?? '')
    // The whole province is the geocoder's way of saying it found nothing.
    return precision === 'PROVINCE' ? [] : [{ id: `${index}:${label}`, name: label, lng, lat, precision }]
  })
}
