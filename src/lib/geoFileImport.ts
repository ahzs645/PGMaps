/**
 * Turns a file someone drops on a map into a GeoJSON FeatureCollection with its
 * attributes intact: GeoJSON, zipped shapefiles, KML, and CSV with coordinate
 * columns. Everything runs in the page; nothing is uploaded anywhere.
 *
 * The text parsers are free of DOM access so they can be unit-tested; only
 * `readGeoFile` touches `File`.
 */

export const GEO_FILE_ACCEPT = '.geojson,.json,.zip,.kml,.csv'
export const GEO_FILE_FORMATS = 'GeoJSON, zipped shapefile, KML or CSV with latitude/longitude columns'

export interface ImportedCollection {
  /** File name without its extension, as a layer name. */
  name: string
  collection: GeoJSON.FeatureCollection
  /** Features or rows dropped because they had no usable geometry. */
  skipped: number
}

export class GeoFileImportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GeoFileImportError'
  }
}

function baseName(fileName: string): string {
  return (
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim() || 'Uploaded layer'
  )
}

const GEOMETRY_TYPES = new Set(['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'])

/** RFC 7946 uses longitude/latitude. Legacy GeoJSON can explicitly declare another CRS. */
function checkCrs(raw: unknown) {
  if (raw == null) return
  const crs = raw as { type?: string; properties?: { name?: unknown; code?: unknown } }
  const name =
    typeof raw === 'string'
      ? raw
      : String(crs.type).toLowerCase() === 'epsg'
        ? 'EPSG:' + crs.properties?.code
        : crs.properties?.name
  if (typeof name === 'string') {
    const code = name
      .trim()
      .replace(/^urn:(?:x-)?ogc:def:crs:/i, '')
      .replace(/^https?:\/\/www\.opengis\.net\/(?:def\/crs|gml\/srs)\//i, '')
    if (/^(?:WGS\s*84|(?:OGC[:/](?:[\d.]*[:/])?)?CRS84h?|EPSG(?:\.xml)?[:/#](?:[\d.]*[:/])?(?:4326|4979))$/i.test(code))
      return
  }
  throw new GeoFileImportError('Reproject this GeoJSON to WGS 84 longitude and latitude (EPSG:4326) before import.')
}

type Drawable = Exclude<GeoJSON.Geometry, GeoJSON.GeometryCollection>

/** Keep a multipart observation as one feature per geometry family. Duplicating
 * its value on every component would inflate counts and weighted density. */
function geometryFamilies(geometry: GeoJSON.Geometry): Drawable[] {
  checkCrs((geometry as { crs?: unknown }).crs)
  if (geometry.type !== 'GeometryCollection') return GEOMETRY_TYPES.has(geometry.type) ? [geometry] : []
  const buckets = new Map<string, Drawable[]>()
  if (!Array.isArray(geometry.geometries)) throw new GeoFileImportError('Invalid GeoJSON geometry collection.')
  for (const child of geometry.geometries) {
    if (
      !child ||
      (child.type !== 'GeometryCollection' && (!GEOMETRY_TYPES.has(child.type) || !Array.isArray(child.coordinates)))
    )
      throw new GeoFileImportError('Invalid component in a GeoJSON geometry collection.')
    for (const part of geometryFamilies(child)) {
      const family = part.type.replace(/^Multi/, '')
      const group = buckets.get(family) ?? []
      group.push(part)
      buckets.set(family, group)
    }
  }
  return Array.from(buckets, ([family, parts]) => {
    if (parts.length === 1) return parts[0]
    const coordinates: unknown[] = []
    for (const part of parts) {
      if (part.type === family) coordinates.push(part.coordinates)
      else for (const component of part.coordinates) coordinates.push(component)
    }
    return { type: 'Multi' + family, coordinates } as Drawable
  })
}

/** Workspace adapters run during render, including when the export dialog is closed.
 * Keep geometry errors for the preview and defer identifier checks to that same boundary. */
export function workspaceGeometryFamilies(feature: GeoJSON.Feature): { geometries: Drawable[]; error?: string } {
  try {
    checkCrs((feature as { crs?: unknown }).crs)
    return { geometries: geometryFamilies(feature.geometry) }
  } catch (error) {
    return {
      geometries: [],
      error: error instanceof GeoFileImportError ? error.message : 'Invalid GeoJSON geometry collection.',
    }
  }
}

function isIdentifier(key: string) {
  return (
    /(?:^|[_ .-])(?:id|fid|gid|uid|uuid|code|identifier)$|^(?:objectid|globalid|siteid|sampleid|stationid|featureid|sensorid|postcode|zipcode)$/i.test(
      key,
    ) || /[a-z](?:ID|Id|Code)$/.test(key)
  )
}
function unsafeInteger(value: unknown) {
  return (
    typeof value === 'number' && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
  )
}

export function checkFeatureIdentifiers(id: unknown, properties: GeoJSON.GeoJsonProperties | undefined) {
  if (
    unsafeInteger(id) ||
    Object.entries(properties ?? {}).some(([key, value]) => unsafeInteger(value) && isIdentifier(key))
  )
    throw new GeoFileImportError('Quote large integer identifiers as strings in the GeoJSON to preserve their digits.')
}

/** Accept features, feature collections, bare geometries or arrays of them. */
export function toFeatureCollection(input: unknown): { collection: GeoJSON.FeatureCollection; skipped: number } {
  const features: GeoJSON.Feature[] = []
  let skipped = 0
  function visit(node: unknown) {
    if (Array.isArray(node)) return node.forEach(visit)
    if (!node || typeof node !== 'object') return
    const item = node as {
      type?: string
      features?: unknown
      id?: unknown
      properties?: GeoJSON.GeoJsonProperties
      geometry?: GeoJSON.Geometry
      crs?: unknown
    }
    if (item.type === 'FeatureCollection' && Array.isArray(item.features)) {
      checkCrs(item.crs)
      return item.features.forEach(visit)
    }
    const feature = item.type === 'Feature'
    if (feature) checkCrs(item.crs)
    const geometry = feature ? item.geometry : (node as GeoJSON.Geometry)
    const families = geometry ? geometryFamilies(geometry) : []
    if (!families.length) {
      if (feature || item.type === 'GeometryCollection') skipped++
      return
    }
    const id = feature ? item.id : undefined
    const properties = feature ? item.properties : null
    checkFeatureIdentifiers(id, properties)
    for (const geometry of families)
      features.push({
        type: 'Feature',
        geometry,
        properties: { ...properties },
        ...(typeof id === 'string' || typeof id === 'number' ? { id } : {}),
      })
  }
  visit(input)
  return { collection: { type: 'FeatureCollection', features }, skipped }
}

export function parseGeoJsonText(text: string): { collection: GeoJSON.FeatureCollection; skipped: number } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new GeoFileImportError('This file is not valid JSON.')
  }
  const result = toFeatureCollection(parsed)
  if (result.collection.features.length === 0)
    throw new GeoFileImportError('No features with geometry were found in this GeoJSON.')
  return result
}

/** Minimal RFC 4180 reader: quoted fields, escaped quotes, commas and newlines inside quotes. */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const source = text.replace(/^\uFEFF/, '')
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"'
        index += 1
      } else if (char === '"') {
        quoted = false
      } else {
        field += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }
  if (quoted) throw new GeoFileImportError('Close the quoted CSV field before importing.')
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''))
}

// Prefer a full latitude/longitude pair to generic grid coordinates.
const LATITUDE_KEYS = ['latitude', 'lat', 'lat_dd', 'latitude_dd']
const LONGITUDE_KEYS = ['longitude', 'lon', 'lng', 'long', 'lon_dd', 'lng_dd', 'long_dd', 'longitude_dd']

function findColumn(headers: string[], candidates: string[]): number {
  for (const candidate of candidates) {
    const index = headers.indexOf(candidate)
    if (index >= 0) return index
  }
  return -1
}

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/
const numberOrNaN = (s: string) => (DECIMAL.test(s) ? Number(s) : NaN)
function importedValue(key: string, raw: string): string | number | null {
  const value = raw.trim()
  if (!value) return null
  // An identifier can be all digits without being a quantity.
  if (isIdentifier(key) || /^[+-]?0\d+$/.test(value)) return value
  const number = numberOrNaN(value)
  if (!Number.isFinite(number) || (/^[+-]?\d+$/.test(value) && !Number.isSafeInteger(number))) return value
  return number
}

/** Recognize missing-value tokens only in otherwise numeric measurement columns. */
function normalizeMissingNumbers(features: GeoJSON.Feature[]) {
  const numeric = new Set<string>()
  const text = new Set<string>()
  const missing = new Map<string, Record<string, unknown>[]>()
  for (const { properties } of features) {
    if (!properties) continue
    for (const [key, value] of Object.entries(properties)) {
      if (value == null || value === '') continue
      if (typeof value === 'number') numeric.add(key)
      else if (typeof value === 'string' && /^(?:NA|N\/A|NaN)$/i.test(value)) {
        const rows = missing.get(key) ?? []
        rows.push(properties)
        missing.set(key, rows)
      } else text.add(key)
    }
  }
  for (const [key, rows] of missing) {
    if (!numeric.has(key) || text.has(key)) continue
    for (const row of rows) row[key] = null
  }
}

/** A point per row from latitude/longitude columns; rows without valid coordinates are skipped. */
export function parseCsvText(text: string): { collection: GeoJSON.FeatureCollection; skipped: number } {
  const rows = parseCsvRows(text)
  if (rows.length < 2) throw new GeoFileImportError('This CSV has no data rows.')
  const [rawHeaders, ...body] = rows
  const headers = rawHeaders.map((value, index) => value.trim() || 'Column ' + (index + 1))
  const keys = headers.map((key) => key.toLowerCase())
  if (new Set(keys).size !== keys.length)
    throw new GeoFileImportError('Rename duplicate CSV columns so every header is unique.')
  const lat = findColumn(keys, LATITUDE_KEYS)
  const lon = findColumn(keys, LONGITUDE_KEYS)
  const x = keys.indexOf('x')
  const y = keys.indexOf('y')
  // Preserve x/lat or lon/y input when those are the only coordinates. A
  // lone degree field must never replace just one axis of a complete pair.
  const useXY = x >= 0 && y >= 0 && (lat < 0 || lon < 0)
  const latIndex = useXY || lat < 0 ? y : lat
  const lonIndex = useXY || lon < 0 ? x : lon
  if (latIndex < 0 || lonIndex < 0) {
    throw new GeoFileImportError(
      'Add latitude and longitude columns (named lat/latitude and lon/lng/longitude) to place CSV rows on the map.',
    )
  }
  const features: GeoJSON.Feature[] = []
  let skipped = 0
  for (const [row, cells] of body.entries()) {
    if (cells.length > headers.length)
      throw new GeoFileImportError(
        'CSV row ' + (row + 2) + ' has more cells than the header. Check the delimiter and quoted values.',
      )
    const lat = numberOrNaN((cells[latIndex] ?? '').trim())
    const lon = numberOrNaN((cells[lonIndex] ?? '').trim())
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      skipped += 1
      continue
    }
    const properties: Record<string, unknown> = Object.create(null)
    headers.forEach((header, index) => {
      if (index === latIndex || index === lonIndex) return
      properties[header] = importedValue(header, cells[index] ?? '')
    })
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: { ...properties },
    })
  }
  if (features.length === 0) throw new GeoFileImportError('No CSV rows had valid latitude and longitude values.')
  normalizeMissingNumbers(features)
  return { collection: { type: 'FeatureCollection', features }, skipped }
}

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
}

/** KML tags can use a default namespace or a prefix. Match the local name exactly. */
function tags(source: string, tag: string) {
  const name = '(?:[\\w.-]+:)?' + tag
  // A self-closing empty field must not consume the following field's value.
  return source.matchAll(
    new RegExp('<' + name + '(?=[\\s/>])([^>]*?)(?:/\\s*>|>([\\s\\S]*?)</' + name + '\\s*>)', 'gi'),
  )
}
function tagContent(source: string, tag: string): string | null {
  return tags(source, tag).next().value?.[2] ?? null
}
function allTags(source: string, tag: string) {
  return Array.from(tags(source, tag), (m) => m[2] ?? '')
}
function attribute(attributes: string, key: string) {
  const match = new RegExp('(?:^|\\s)' + key + '\\s*=\\s*([\\x22\\x27])([\\s\\S]*?)\\1', 'i').exec(attributes)
  return match ? decodeXml(match[2]) : ''
}

function kmlCoordinates(text: string): Array<[number, number]> {
  const coordinates: Array<[number, number]> = []
  for (const tuple of text.trim().split(/\s+/)) {
    const parts = tuple.split(',')
    const lon = numberOrNaN(parts[0]),
      lat = numberOrNaN(parts[1] ?? '')
    if (parts.length > 3 || !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)
      return []
    coordinates.push([lon, lat])
  }
  return coordinates
}

function kmlGeometries(placemark: string): GeoJSON.Geometry[] {
  const geometries: GeoJSON.Geometry[] = []
  for (const point of allTags(placemark, 'Point')) {
    const coordinates = kmlCoordinates(tagContent(point, 'coordinates') ?? '')
    if (coordinates.length !== 1) return []
    geometries.push({ type: 'Point', coordinates: coordinates[0] })
  }
  for (const line of allTags(placemark, 'LineString')) {
    const coordinates = kmlCoordinates(tagContent(line, 'coordinates') ?? '')
    if (coordinates.length < 2) return []
    geometries.push({ type: 'LineString', coordinates })
  }
  for (const polygon of allTags(placemark, 'Polygon')) {
    const outer = kmlCoordinates(tagContent(tagContent(polygon, 'outerBoundaryIs') ?? '', 'coordinates') ?? '')
    const holes = allTags(polygon, 'innerBoundaryIs').map((inner) =>
      kmlCoordinates(tagContent(inner, 'coordinates') ?? ''),
    )
    const coordinates = [outer, ...holes]
    // Dropping just the bad vertices or a hole changes the resulting area.
    if (
      coordinates.some(
        (ring) => ring.length < 4 || ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1],
      )
    )
      return []
    geometries.push({ type: 'Polygon', coordinates })
  }
  return geometries
}

/** Placemarks with their name, description and ExtendedData as properties. */
export function parseKmlText(text: string): { collection: GeoJSON.FeatureCollection; skipped: number } {
  const features: GeoJSON.Feature[] = []
  let skipped = 0
  // Keep literal data in coordinates and fields while excluding apparent
  // tags inside descriptions and comments from the geometry scan.
  const source = text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, value: string) =>
      value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    )
    .replace(/<!--[\s\S]*?-->/g, '')
  const textFields = new Map<string, Set<string>>()
  for (const [, attrs, body = ''] of tags(source, 'Schema')) {
    const strings = new Set<string>()
    for (const [, field] of tags(body, 'SimpleField')) {
      if (attribute(field, 'type').toLowerCase() === 'string') strings.add(attribute(field, 'name'))
    }
    textFields.set('#' + attribute(attrs, 'id'), strings)
  }
  for (const [, attributes, placemark = ''] of tags(source, 'Placemark')) {
    const properties: Record<string, unknown> = Object.create(null)
    const name = tagContent(placemark, 'name')
    if (name != null) properties.name = decodeXml(name)
    const description = tagContent(placemark, 'description')
    if (description != null)
      properties.description = decodeXml(description)
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    for (const [, attrs, body = ''] of tags(placemark, 'Data')) {
      const key = attribute(attrs, 'name')
      if (key) properties[key] = importedValue(key, decodeXml(tagContent(body, 'value') ?? ''))
    }
    function readFields(body: string, strings?: Set<string>) {
      for (const [, attrs, content = ''] of tags(body, 'SimpleData')) {
        const key = attribute(attrs, 'name')
        if (!key) continue
        const value = decodeXml(content)
        properties[key] = strings?.has(key) ? value : importedValue(key, value)
      }
    }
    const schemaData = Array.from(tags(placemark, 'SchemaData'))
    if (!schemaData.length) readFields(placemark)
    for (const [, attrs, body = ''] of schemaData) readFields(body, textFields.get(attribute(attrs, 'schemaUrl')))
    const geometries = kmlGeometries(placemark)
    if (geometries.length === 0) {
      skipped += 1
      continue
    }
    const geometry: GeoJSON.Geometry =
      geometries.length === 1 ? geometries[0] : { type: 'GeometryCollection', geometries }
    const id = attribute(attributes, 'id')
    features.push({ type: 'Feature', geometry, properties, ...(id ? { id } : {}) })
  }
  normalizeMissingNumbers(features)
  const result = toFeatureCollection({ type: 'FeatureCollection', features })
  if (result.collection.features.length === 0)
    throw new GeoFileImportError('No placemarks with valid longitude and latitude geometry were found in this KML.')
  return { collection: result.collection, skipped: skipped + result.skipped }
}

/**
 * Reads a dropped or chosen file. A `.zip` goes through shpjs, which reprojects
 * from the shapefile's `.prj`; without one, coordinates are taken as degrees.
 */
export async function readGeoFile(file: File): Promise<ImportedCollection> {
  const lowerName = file.name.toLowerCase()
  const name = baseName(file.name)
  if (lowerName.endsWith('.zip')) {
    const shp = (await import('shpjs')).default
    let parsed: unknown
    try {
      parsed = await shp(await file.arrayBuffer())
    } catch {
      throw new GeoFileImportError('This zip does not contain a readable shapefile (.shp, .dbf and ideally .prj).')
    }
    const result = toFeatureCollection(parsed)
    if (result.collection.features.length === 0)
      throw new GeoFileImportError('The shapefile has no features with geometry.')
    return { name, ...result }
  }
  if (lowerName.endsWith('.geojson') || lowerName.endsWith('.json'))
    return { name, ...parseGeoJsonText(await file.text()) }
  if (lowerName.endsWith('.kml')) return { name, ...parseKmlText(await file.text()) }
  if (lowerName.endsWith('.csv')) return { name, ...parseCsvText(await file.text()) }
  throw new GeoFileImportError(`${file.name} is not a supported format. Use ${GEO_FILE_FORMATS}.`)
}
