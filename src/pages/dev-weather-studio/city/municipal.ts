import clipping from 'polygon-clipping'
import { EARTH_RADIUS_METERS } from '@pgmaps/geo-toolkit/terrain/terrain'
import { CITY_SPAN, type CityBuilding, type CityLocation, type CityPoint } from './types'

export const MUNICIPAL_SOURCE = 'https://www.arcgis.com/home/item.html?id=2f515830cc0843cc857ae2dea9ad5e5b'
export const MUNICIPAL_LICENSE =
  'https://pgmapinfo.princegeorge.ca/opendata/CityofPrinceGeorge_Open_Government_License_Open_Data.pdf'
export const MUNICIPAL_CREDIT =
  'Contains information licensed under the Open Government License – City of Prince George.'

const LAYER = 'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/OpenData_Cadastre/FeatureServer/7'
const HALF = CITY_SPAN / 2
const RAD = Math.PI / 180
const DEGREE = EARTH_RADIUS_METERS * RAD
const SQUARE: CityPoint[][] = [
  [
    [-HALF, -HALF],
    [HALF, -HALF],
    [HALF, HALF],
    [-HALF, HALF],
    [-HALF, -HALF],
  ],
]
const INVALID = 'The Prince George building layer is incomplete or inconsistent.'

/** One reproducible GeoJSON query for the downtown preset. Request full
 * polygons including holes so the square can clip them in local metres. */
export function municipalBuildingsUrl({ lng, lat }: CityLocation) {
  const dy = HALF / DEGREE
  const dx = dy / Math.cos(lat * RAD)
  const geometry = [lng - dx, lat - dy, lng + dx, lat + dy].map((n) => n.toFixed(10)).join(',')
  return (
    LAYER +
    '/query?' +
    new URLSearchParams({
      where: '1=1',
      geometry,
      geometryType: 'esriGeometryEnvelope',
      spatialRel: 'esriSpatialRelIntersects',
      inSR: '4326',
      outSR: '4326',
      f: 'geojson',
      outFields: 'OBJECTID,Name,BuildingType,BuildingHeight,TopElevation,GroundElevation,hide',
      returnGeometry: 'true',
      geometryPrecision: '7',
      orderByFields: 'OBJECTID ASC',
    })
  )
}

interface Properties {
  Name: string | null
  hide: number
  BuildingHeight: number | null
  TopElevation: number | null
  GroundElevation: number | null
}

type ResponseData = GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, Properties> & {
  exceededTransferLimit?: boolean
  properties?: { exceededTransferLimit?: boolean }
}

/** Used by the archive generator. Retain the city's own polygons and heights
 * together, independent of any OpenStreetMap features. Omit entries marked
 * hide=1 and buildings with no height. No default extrusion is applied. */
export async function municipalBuildings(
  location: CityLocation,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<CityBuilding[]> {
  signal.throwIfAborted()
  const response = await request(municipalBuildingsUrl(location), { signal })
  if (!response.ok) throw new Error(`Prince George buildings unavailable (HTTP ${response.status}).`)
  const data: ResponseData = await response.json()
  signal.throwIfAborted()
  if (
    data?.type !== 'FeatureCollection' ||
    !Array.isArray(data.features) ||
    data.features.length >= 2000 ||
    data.exceededTransferLimit ||
    data.properties?.exceededTransferLimit
  )
    throw new Error(INVALID)
  const horizontal = DEGREE * Math.cos(location.lat * RAD)
  const project = ([x, y]: GeoJSON.Position): CityPoint => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(INVALID)
    return [
      Math.round((x - location.lng) * horizontal * 100) / 100,
      Math.round((y - location.lat) * DEGREE * 100) / 100,
    ]
  }

  const buildings: CityBuilding[] = []
  for (const { properties, geometry } of data.features) {
    if (!properties || !geometry) throw new Error(INVALID)
    const { hide, BuildingHeight: height, TopElevation: top, GroundElevation: ground, Name } = properties
    if (hide === 1 || height === null || top === null || ground === null) continue
    // All three municipal measurements are rounded independently to cm.
    // Keep the reported relative height, not the roof's absolute elevation.
    if (
      hide !== 0 ||
      !Number.isFinite(height) ||
      height <= 0 ||
      !Number.isFinite(top) ||
      !Number.isFinite(ground) ||
      Math.abs(Math.round(top * 100) - Math.round(ground * 100) - Math.round(height * 100)) > 1
    )
      throw new Error(INVALID)
    if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') throw new Error(INVALID)
    const parts = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
    const name = Name?.trim()
    for (const part of parts) {
      const polygon = part.map((ring) => ring.map(project))
      // A concave footprint can intersect the square in separate polygons.
      // Keep every non-empty part with its own holes and the original height.
      for (const rings of clipping.intersection(polygon, SQUARE)) {
        buildings.push({ rings, height, estimated: false, ...(name ? { name } : {}) })
      }
    }
  }
  if (!buildings.length) throw new Error(INVALID)
  return buildings
}
