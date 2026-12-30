export interface WeatherPoint {
  lng: number
  lat: number
  label?: string
}

const PLACES: readonly WeatherPoint[] = [
  { label: 'Prince George, BC', lat: 53.9166, lng: -122.753 },
  { label: 'Vancouver, BC', lat: 49.2827, lng: -123.1207 },
  { label: 'Prince Rupert, BC', lat: 54.3151, lng: -130.3208 },
  { label: 'Miami, Florida', lat: 25.7743, lng: -80.1937 },
  { label: 'San Juan, Puerto Rico', lat: 18.4663, lng: -66.1057 },
  { label: 'New Orleans, Louisiana', lat: 29.9546, lng: -90.0751 },
]

export function validPoint(lat: number, lng: number) {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180
}

export function coordinates({ lat, lng }: WeatherPoint) {
  return Math.abs(lat).toFixed(3) + (lat < 0 ? '°S  ' : '°N  ') + Math.abs(lng).toFixed(3) + (lng < 0 ? '°W' : '°E')
}

/** A decimal latitude, longitude pair never needs a geocoder. */
export function coordinatePoint(query: string): WeatherPoint | null {
  const parts = /^([+-]?\d+(?:\.\d+)?)\s*°?\s*([NS]?)(?:\s*,\s*|\s+)([+-]?\d+(?:\.\d+)?)\s*°?\s*([EW]?)$/i.exec(
    query.trim(),
  )
  if (!parts) return null
  const [, latitude, ns, longitude, ew] = parts
  if ((ns && Number(latitude) < 0) || (ew && Number(longitude) < 0)) return null
  const lat = Number(latitude) * (/s/i.test(ns) ? -1 : 1)
  const lng = Number(longitude) * (/w/i.test(ew) ? -1 : 1)
  return validPoint(lat, lng) ? { lat, lng } : null
}

export function geocoderUrl(query: string) {
  if (query.length < 2 || (/^[\d+.,°\sNSEW-]+$/i.test(query) && /\d/.test(query))) return null
  const params = new URLSearchParams({ name: query, count: '6', language: 'en', format: 'json' })
  return 'https://geocoding-api.open-meteo.com/v1/search?' + params
}

export function geocoderPlaces(payload: unknown): WeatherPoint[] {
  const data = payload as { results?: Record<string, unknown>[]; error?: boolean } | null
  if (!data || data.error || typeof data !== 'object' || (data.results != null && !Array.isArray(data.results))) {
    throw Error('Invalid search results')
  }
  return (data.results ?? []).flatMap((place) => {
    if (!place || typeof place.name !== 'string' || !place.name.trim()) return []
    const { latitude: lat, longitude: lng } = place
    if (typeof lat !== 'number' || typeof lng !== 'number' || !validPoint(lat, lng)) return []
    const parts = [place.name, place.admin1, place.country].filter((part) => typeof part === 'string' && part.trim())
    return [{ lat, lng, label: [...new Set(parts)].join(', ') }]
  })
}

function localName(name: string) {
  return name
    .toLowerCase()
    .replace(/[,.\s]+/g, ' ')
    .trim()
    .replace(/\bbritish columbia\b/g, 'bc')
}

/** Prefer local matches, especially Prince George, BC over homonyms. */
export function placeMatches(query: string, results: readonly WeatherPoint[]) {
  const position = coordinatePoint(query)
  if (position) return [position]
  const lower = localName(query).replace(/^pg( bc)?$/, 'prince george')
  const matches = PLACES.filter((place) => place.label && localName(place.label).includes(lower))
  for (const result of results) {
    if (!matches.some((p) => Math.abs(p.lng - result.lng) < 0.01 && Math.abs(p.lat - result.lat) < 0.01)) {
      matches.push(result)
    }
  }
  return matches
}
