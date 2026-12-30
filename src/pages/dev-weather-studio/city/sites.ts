import { CITY_N, CITY_SPAN, type CityLocation, type CitySite, type CityTerrain, type CityVector } from './types'

/** Capture date, distinct from the source survey and map publication dates. */
export const CITY_CAPTURED = '2026-12-29'
export const CITY_SITES: CityLocation[] = [
  { name: 'Vancouver', lat: 49.2834, lng: -123.1187 },
  { name: 'Prince George', lat: 53.9114, lng: -122.749 },
]

type Layer = 'osm' | 'terrain' | 'municipal'
type TerrainRecord = Omit<CityTerrain, 'elevation'> & { elevation: number[] }
export interface CityArchive<T> {
  captured: string
  location: CityLocation
  spanMetres: number
  cellsPerSide: number
  sources: string[]
  licence: string
  data: T
}

export function cityArchiveName(site: CityLocation, layer: Layer) {
  return site.name.toLowerCase().replace(/ /g, '-') + '-' + CITY_CAPTURED + '.' + layer + '.json.gz'
}

const matches = (a: CityLocation, b: CityLocation) => a.lat === b.lat && a.lng === b.lng

async function readArchive<T>(site: CityLocation, layer: Layer, signal: AbortSignal) {
  // The Node packer also reads the catalogue. Only browser requests need
  // the Vite deployment base and host settings from fetchJson.
  const { fetchJson } = await import('@/lib/fetchJson')
  signal.throwIfAborted()
  const url = '/weather-studio/cities/' + cityArchiveName(site, layer)
  const record = await fetchJson<CityArchive<T>>(url, signal)
  if (
    record?.captured !== CITY_CAPTURED ||
    !record.location ||
    !matches(record.location, site) ||
    record.spanMetres !== CITY_SPAN ||
    record.cellsPerSide !== CITY_N ||
    !record.data
  )
    throw new Error(`The ${site.name} ${layer} archive does not match this view.`)
  return record.data
}

/** Each database retains its own licence and provenance. For Prince George
 * display municipal buildings independently of the OSM streets and parks.
 */
async function archived(site: CityLocation, signal: AbortSignal) {
  const [map, terrain, municipal] = await Promise.all([
    readArchive<CityVector>(site, 'osm', signal),
    readArchive<TerrainRecord>(site, 'terrain', signal),
    site.name === 'Prince George'
      ? readArchive<Pick<CityVector, 'buildings' | 'credit'>>(site, 'municipal', signal)
      : null,
  ])
  const features = municipal
    ? { ...map, buildings: municipal.buildings, credit: municipal.credit + ' · ' + map.credit }
    : map
  if (
    (municipal && (!municipal.credit || map.buildings?.length)) ||
    !Array.isArray(features.buildings) ||
    !features.buildings.length ||
    !Array.isArray(features.roads) ||
    !Array.isArray(features.parks) ||
    !Array.isArray(features.water) ||
    !map.credit ||
    !terrain.credit ||
    !Number.isFinite(terrain.resolution) ||
    terrain.resolution <= 0 ||
    !Array.isArray(terrain.elevation) ||
    terrain.elevation.length !== (CITY_N + 1) ** 2 ||
    !terrain.elevation.every(Number.isFinite)
  )
    throw new Error(`The ${site.name} city data is incomplete.`)
  return { features, terrain: { ...terrain, elevation: new Float32Array(terrain.elevation) } }
}

async function live(location: CityLocation, signal: AbortSignal) {
  const [{ cityVector }, { cityTerrain }] = await Promise.all([import('./vector'), import('./terrain')])
  signal.throwIfAborted()
  const [features, terrain] = await Promise.all([cityVector(location, signal), cityTerrain(location, signal)])
  return { features, terrain }
}

/** Only the exact preset centres use bundled data. A failed live request
 * must never show a different city's buildings under the requested name.
 */
export async function loadCity(location: CityLocation, signal: AbortSignal): Promise<CitySite> {
  signal.throwIfAborted()
  if (
    !Number.isFinite(location.lng) ||
    Math.abs(location.lng) > 180 ||
    !Number.isFinite(location.lat) ||
    Math.abs(location.lat) > 85
  )
    throw new Error('Choose a longitude within ±180° and a latitude within ±85°.')
  const preset = CITY_SITES.find((site) => matches(site, location))
  const controller = new AbortController()
  const cancel = () => controller.abort(signal.reason)
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const data = preset ? await archived(preset, controller.signal) : await live(location, controller.signal)
    signal.throwIfAborted()
    return { location, ...data }
  } finally {
    signal.removeEventListener('abort', cancel)
    // Stop pending requests for the other layer if either provider failed.
    controller.abort()
  }
}
