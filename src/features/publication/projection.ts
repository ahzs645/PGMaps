import proj4 from 'proj4'
import { projectionDefinition } from '@/lib/geo/projectedCrs'
import { checkFeatureIdentifiers } from '@/lib/geoFileImport'
import { MAX_PRINT_FEATURES, MAX_PRINT_VERTICES, type PublicationSource } from './model'

import { extend, localUtm, type Bounds } from './eligibility'

export type { Bounds } from './eligibility'
export type XY = [number, number]

export function metres(epsg: number) {
  return proj4('EPSG:4326', projectionDefinition(epsg))
}

/** Validate every coordinate, including holes and multipart geometries, before any projection or export. */
function visit(source: PublicationSource, point: (x: number, y: number) => void) {
  let vertices = 0
  function coordinates(value: unknown, levels: number, polygon: boolean) {
    if (!Array.isArray(value) || !value.length) throw Error('Check for empty or malformed geometry.')
    if (!levels) {
      const [x, y] = value
      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90)
        throw Error('Expected WGS 84 longitude and latitude in degrees. Check the coordinate order and source CRS.')
      if (++vertices > MAX_PRINT_VERTICES)
        throw Error(`Filter or simplify the layer to ${MAX_PRINT_VERTICES.toLocaleString('en-US')} vertices or fewer.`)
      point(x, y)
    } else {
      for (const part of value) coordinates(part, levels - 1, polygon)
      if (polygon && levels === 1) {
        const a = value[0],
          b = value[value.length - 1]
        if (value.length < 4 || a[0] !== b[0] || a[1] !== b[1]) throw Error('Close every polygon ring before export.')
      }
      if (source.geometry === 'line' && levels === 1 && value.length < 2)
        throw Error('Lines need at least two vertices.')
    }
  }
  if (source.geometryError) throw Error(source.geometryError)
  if (!source.features.length) throw Error('There are no features to print. Check the active filters.')
  if (source.features.length > MAX_PRINT_FEATURES)
    throw Error(`Filter the layer to ${MAX_PRINT_FEATURES.toLocaleString('en-US')} features or fewer for print.`)
  const type = { point: 'Point', line: 'LineString', fill: 'Polygon' }[source.geometry]
  for (const { geometry, id, properties } of source.features) {
    checkFeatureIdentifiers(id, properties)
    if (
      !geometry ||
      geometry.type === 'GeometryCollection' ||
      (geometry.type !== type && geometry.type !== 'Multi' + type)
    )
      throw Error('Print one geometry family at a time. Separate points, lines and polygons into layers.')
    coordinates(
      geometry.coordinates,
      { point: 0, line: 1, fill: 2 }[source.geometry] + Number(geometry.type.startsWith('Multi')),
      source.geometry === 'fill',
    )
  }
}

function boundsOf(source: PublicationSource, epsg?: number) {
  const bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity]
  const projection = epsg && epsg !== 4326 ? metres(epsg) : undefined
  visit(source, (x, y) => {
    if (projection) extend(bounds, ...projection.forward([x, y] as XY))
    else extend(bounds, x, y)
  })
  return bounds
}

function inBcRegion([w, s, e, n]: Bounds) {
  // Include the edges of BC study polygons and coastal waters.
  return w >= -140 && s >= 47 && e <= -113 && n <= 61
}

/** Choose a single CRS for the input and context. The primary layer alone sets the frame. */
export function projectedBounds(
  source: PublicationSource,
  inCrs?: number,
  fallback: 'local' | 'regional' | 'graph' = 'local',
  background?: PublicationSource,
) {
  const geo = boundsOf(source)
  const context = background && boundsOf(background)
  const utm = localUtm(geo, inCrs)
  let epsg: number
  if (inCrs !== 3005 && utm && (!context || localUtm(context, utm))) epsg = utm
  else if (fallback === 'graph' && !inCrs) epsg = 4326
  else if (
    (inCrs === 3005 || (!inCrs && fallback === 'regional')) &&
    inBcRegion(geo) &&
    (!context || inBcRegion(context))
  )
    epsg = 3005
  else throw Error('Select a local study area within 6° of one UTM central meridian and between 80°S and 84°N.')
  return {
    epsg,
    geo,
    bounds: epsg === 4326 ? geo : boundsOf(source, epsg),
    contextBounds: background && boundsOf(background, epsg),
  }
}

export function suggestedDistance(bounds: Bounds, fraction: number) {
  const span = Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1])
  return Math.min(500_000, Math.max(1, Number(((span || 1000) * fraction).toPrecision(2))))
}

export function fitExtent(bounds: Bounds, width: number, height: number, geographic = false) {
  const [w, s, e, n] = bounds
  // Short single-column and paired frames still need room for the largest
  // point symbol (4 mm diameter), its outline and the edge of the frame.
  const usable = (mm: number) => Math.min(mm / 1.12, Math.max(mm - 4.8, mm / 2))
  const fit = Math.max((e - w) / usable(width), (n - s) / usable(height))
  // Reserve a legible metre grid even for coincident or sub-metre observations.
  const scale = Math.max(fit, (geographic ? 0.01 : fit ? 10 : 500) / Math.min(width, height))
  const dx = width * scale,
    dy = height * scale
  const extent: Bounds = [(w + e - dx) / 2, (s + n - dy) / 2, (w + e + dx) / 2, (s + n + dy) / 2]
  return { extent, scale }
}
