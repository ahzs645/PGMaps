import proj4 from 'proj4'
import { fetchJson } from '@/lib/fetchJson'
import { outlinesIn } from '@/lib/pgCity'
import { citySheet } from '@/lib/pgCitySheet'
import { projectionDefinition } from '@/lib/geo/projectedCrs'
import cityJsonUrl from '../dev-lidar/buildings.generated.city.jsonl?url'
import { CITY_OUTLINE, type BBox, type ContextData, type SiteBuilding } from './types'

// UNBC campus within the LiDAR survey tile, and the downtown civic precinct.
export const ROOF_BOUNDS: BBox = [-122.8183, 53.8904, -122.8111, 53.8954]
export const CIVIC_BOUNDS: BBox = [-122.7515, 53.9105, -122.742, 53.9155]

interface RoofRow {
  id: string
  vertices: number[][]
  CityObjects: Record<
    string,
    {
      attributes: { height_m: number; rf_h_ground: number }
      geometry: Array<{ lod: string; type: string; boundaries: number[][][] }>
    }
  >
}

/** Read only the input roof patches in PG Maps' Roofer snapshot. The child objects
 * are fitted 3D models of the same patches and must not be counted again. */
export async function loadRoofs(): Promise<SiteBuilding[]> {
  // Vite already prefixes the asset URL with the deployment base.
  const response = await fetch(cityJsonUrl)
  if (!response.ok) throw Error(`Could not load the LiDAR roof sample (${response.status}).`)
  const [header, ...rows] = (await response.text()).trim().split(/\r?\n/)
  const { metadata, transform } = JSON.parse(header)
  if (!rows.length || !metadata?.referenceSystem?.endsWith('/EPSG/0/3157') || !transform)
    throw Error('Unexpected LiDAR roof sample or projection.')
  const { scale, translate } = transform
  const toWgs84 = proj4(projectionDefinition(3157), 'EPSG:4326')
  return rows.map((line) => {
    const { id, vertices, CityObjects } = JSON.parse(line) as RoofRow
    const patch = CityObjects[id]
    const footprint = patch.geometry.find((shape) => shape.lod === '0' && shape.type === 'MultiSurface')
    if (footprint?.boundaries.length !== 1) throw Error(`Unexpected footprint for ${id}.`)
    const coordinates = footprint.boundaries[0].map((ring) => {
      const points = ring.map((index) => {
        const [x, y] = vertices[index]
        return toWgs84.forward([x * scale[0] + translate[0], y * scale[1] + translate[1]])
      })
      // CityJSON rings close implicitly. Keep every hole in the GeoJSON footprint.
      if (ring[0] !== ring[ring.length - 1]) points.push(points[0])
      return points
    })
    const { height_m, rf_h_ground } = patch.attributes
    return {
      id,
      name: `Roof candidate ${id.replace(/^roof-/, '')}`,
      geometry: { type: 'Polygon', coordinates },
      heightM: Number.isFinite(height_m) ? height_m : null,
      groundM: Number.isFinite(rf_h_ground) ? rf_h_ground : null,
      floors: null,
      use: null,
      source: 'PG Maps LiDAR · roof candidate',
    }
  })
}

type CityGeometry = GeoJSON.Point | GeoJSON.LineString | GeoJSON.MultiLineString | SiteBuilding['geometry']

async function cityFeatures<G extends CityGeometry>(path: string, types: G['type'][]) {
  const collection = await fetchJson<GeoJSON.FeatureCollection<G>>(path)
  if (collection.type !== 'FeatureCollection' || !Array.isArray(collection.features))
    throw Error(`Expected GeoJSON features in ${path}.`)
  return collection.features.filter(({ geometry, properties }) => {
    if (!geometry || !types.includes(geometry.type) || !geometry.coordinates.length)
      throw Error(`Unexpected geometry in ${path}.`)
    return properties?.LifeCycleStatus !== 'RMV'
  })
}

const text = (value: unknown) => (typeof value === 'string' && value.trim()) || null

export async function loadCivic(): Promise<SiteBuilding[]> {
  const features = await cityFeatures<SiteBuilding['geometry']>('/data/citypg/civic_facility_buildings.geojson', [
    'Polygon',
    'MultiPolygon',
  ])
  return features.map(({ geometry, properties }) => {
    const p = properties ?? {}
    const id = p.gisuid ?? p.OBJECTID
    // Asset installation is the only available date. Heights and storeys are absent.
    const year = Number.isFinite(p.InstallDate) ? new Date(p.InstallDate).getUTCFullYear() : null
    return {
      id: `civic-${id}`,
      name: text(p.LongName) ?? text(p.ShortName) ?? `Civic facility ${id}`,
      geometry,
      year: Number.isFinite(year) ? year : null,
      heightM: null,
      floors: null,
      use: text(p.SubType_TEXT),
      source: 'City of Prince George · civic facility',
    }
  })
}

const MARGIN = 0.002

/** The City's building outlines and reported heights, with a margin so the boundary can move a little. */
export async function loadDowntown(): Promise<SiteBuilding[]> {
  const { buildings, origin } = await citySheet()
  const [west, south, east, north] = CIVIC_BOUNDS
  return outlinesIn(buildings, origin, [west - MARGIN, south - MARGIN, east + MARGIN, north + MARGIN]).map(
    ({ item, geometry }) => ({
      id: `city-${item.id}`,
      name: item.name || `Building ${item.id}`,
      geometry,
      heightM: item.height,
      groundM: item.ground,
      floors: null,
      // "General" is the City's class for everything it has not classified.
      use: item.kind === 'General' ? null : item.kind,
      source: CITY_OUTLINE,
    }),
  )
}

/** Keep only useful municipal attributes before sending features to the map worker. */
async function layer<G extends CityGeometry>(
  path: string,
  types: G['type'][],
  nameField: string | null,
  fields: string[],
): Promise<GeoJSON.FeatureCollection<G>> {
  const features = await cityFeatures<G>(path, types)
  return {
    type: 'FeatureCollection',
    features: features.map(({ geometry, properties }) => {
      const p = properties ?? {}
      const id = p.gisuid ?? p.OBJECTID
      return {
        type: 'Feature',
        id,
        geometry,
        properties: {
          id,
          name: (nameField && text(p[nameField])) ?? text(p.Location) ?? '',
          ...Object.fromEntries(fields.map((key) => [key, p[key] ?? null])),
        },
      }
    }),
  }
}

async function streets() {
  // Share the PG routing graph and its street geometry with the local place search.
  const { loadModel } = await import('../dev-flatten/routing')
  return (await loadModel(true, 'pg')).streets
}

export async function loadContext(): Promise<{ data: ContextData; unavailable: (keyof ContextData)[] }> {
  const [roads, trees, stops, cycling, parks] = await Promise.allSettled([
    streets(),
    layer<GeoJSON.Point>('/data/citypg/parks_trees.geojson', ['Point'], 'CommonName', [
      'CommonName',
      'ParkName',
      'TreeClassification',
      'TreeHeight_m',
      'DBH',
    ]),
    layer<GeoJSON.Point>('/data/citypg/transit_bus_stops.geojson', ['Point'], 'StopName', [
      'StopName',
      'StopID',
      'Accessible',
    ]),
    layer<GeoJSON.LineString | GeoJSON.MultiLineString>(
      '/data/citypg/active_transportation_cycle_network.geojson',
      ['LineString', 'MultiLineString'],
      null,
      ['NetworkType'],
    ),
    layer<GeoJSON.Polygon | GeoJSON.MultiPolygon>(
      '/data/heat-shade/citypg_park_open_spaces.geojson',
      ['Polygon', 'MultiPolygon'],
      'ParkName',
      ['ParkName', 'ParkClassification', 'SubType_TEXT', 'Developed', 'Shape__Area'],
    ),
  ])
  const unavailable: (keyof ContextData)[] = []
  function available<G extends CityGeometry>(
    name: keyof ContextData,
    result: PromiseSettledResult<GeoJSON.FeatureCollection<G>>,
  ): GeoJSON.FeatureCollection<G> {
    if (result.status === 'fulfilled') return result.value
    unavailable.push(name)
    return { type: 'FeatureCollection', features: [] }
  }
  return {
    data: {
      streets: available('streets', roads),
      trees: available('trees', trees),
      stops: available('stops', stops),
      cycling: available('cycling', cycling),
      parks: available('parks', parks),
    },
    unavailable,
  }
}
