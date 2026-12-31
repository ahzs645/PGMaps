import type { Shape } from '@/lib/geo/albersOverlay'

export type Extent = [number, number, number, number]
type CityGeometry = Shape | GeoJSON.LineString | GeoJSON.MultiLineString
export type CityFeature<G extends CityGeometry = Shape> = GeoJSON.Feature<G, Record<string, unknown>>

export const extentsIntersect = (a: Extent, b: Extent) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]

export function combineExtents(a: Extent, b: Extent): Extent {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]
}

export function boundsOf(shape: Shape): Extent {
  const extent: Extent = [Infinity, Infinity, -Infinity, -Infinity]
  const polygons = shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (const [x, y] of ring) {
        if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) {
          throw new Error('The parcel has coordinates outside WGS 84.')
        }
        extent[0] = Math.min(extent[0], x)
        extent[1] = Math.min(extent[1], y)
        extent[2] = Math.max(extent[2], x)
        extent[3] = Math.max(extent[3], y)
      }
    }
  }
  if (!(extent[0] < extent[2] && extent[1] < extent[3])) throw new Error('The parcel has no usable area.')
  return extent
}

const PAGE_SIZE = 500

export function queryCityPolygons(
  service: string,
  fields: string[],
  signal: AbortSignal,
  query: { extent: Extent } | { pid: string },
): Promise<CityFeature[]> {
  return queryCityGeometries<Shape>(service, fields, signal, query, ['Polygon', 'MultiPolygon'])
}

export function queryCityLines(service: string, where: string, signal: AbortSignal, extent: Extent) {
  return queryCityGeometries<GeoJSON.LineString | GeoJSON.MultiLineString>(
    service,
    [],
    signal,
    { extent },
    ['LineString', 'MultiLineString'],
    where,
  )
}

async function queryCityGeometries<G extends CityGeometry>(
  service: string,
  fields: string[],
  signal: AbortSignal,
  query: { extent: Extent } | { pid: string },
  types: G['type'][],
  where = '1=1',
): Promise<CityFeature<G>[]> {
  const params = new URLSearchParams({
    f: 'geojson',
    where,
    outFields: ['OBJECTID', ...fields].join(','),
    outSR: '4326',
    orderByFields: 'OBJECTID',
    resultRecordCount: String(PAGE_SIZE),
  })
  if ('extent' in query) {
    params.set('geometry', query.extent.join(','))
    params.set('geometryType', 'esriGeometryEnvelope')
    params.set('spatialRel', 'esriSpatialRelIntersects')
    params.set('inSR', '4326')
  } else {
    if (!/^\d{9}$/.test(query.pid)) throw new Error('Invalid cadastral PID.')
    params.set('where', `ParcelID = '${query.pid}'`)
  }
  const features: CityFeature<G>[] = []
  const seen = new Set<number>()
  for (;;) {
    params.set('resultOffset', String(features.length))
    const response = await fetch(`${service}/query?${params}`, { signal, credentials: 'omit' })
    if (!response.ok) throw new Error(`City service returned HTTP ${response.status}.`)
    const data = (await response.json()) as {
      type?: string
      features?: CityFeature<G>[]
      exceededTransferLimit?: boolean
      properties?: { exceededTransferLimit?: boolean }
    }
    if (data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
      throw new Error('City service did not return a feature collection.')
    }
    for (const feature of data.features) {
      const id = feature.properties?.OBJECTID
      if (typeof id !== 'number' || seen.has(id))
        throw new Error('City service returned missing or duplicate feature IDs.')
      if (!feature.geometry || !types.includes(feature.geometry.type)) {
        throw new Error('City service returned incompatible geometry.')
      }
      seen.add(id)
      features.push(feature)
    }
    if (data.features.length < PAGE_SIZE && !data.exceededTransferLimit && !data.properties?.exceededTransferLimit) {
      return features
    }
    if (!data.features.length) throw new Error('City service returned an incomplete feature page.')
  }
}
export function normalizePid(pid: string | null): string | null {
  const digits = pid?.trim().replace(/-/g, '')
  return digits && /^\d{9}$/.test(digits) ? digits : null
}
