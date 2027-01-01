/**
 * Turns a file someone drops on a map into a GeoJSON FeatureCollection with its
 * attributes intact: GeoJSON, shapefiles, KML, KMZ and CSV with coordinate
 * columns. Everything runs in the page; nothing is uploaded anywhere.
 *
 * Text parsers work without a browser. Only the file readers use the File API.
 */

import { unzipSync } from 'fflate'
import { inspectLocalZip } from './boundedZip'
import { parseXml, attributes, child, children, parts, value, type Xml } from './earth/xml'
import { groupShapefileParts, SHAPEFILE_PARTS_ACCEPT, shapefileLayerProblem } from './shapefileParts'

export const GEO_FILE_ACCEPT = `.geojson,.json,.zip,.kml,.kmz,.csv,${SHAPEFILE_PARTS_ACCEPT}`
export const GEO_FILE_FORMATS =
  'GeoJSON, a shapefile (zipped, or its .shp, .dbf and .prj), KML, KMZ or CSV with latitude/longitude columns'
/** The extensions `readGeoFile` reads on their own. */
const READABLE = /\.(geojson|json|zip|kml|kmz|csv)$/i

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

/** Resolve local SchemaData references even if the schema follows its placemarks. */
function kmlStringFields(root: Xml) {
  const schemas = new Map<string, Set<string>>()
  function visit(parent: Xml) {
    for (const el of children(parent)) {
      if (el.localName === 'Folder' || el.localName === 'Document') visit(el)
      if (el.localName !== 'Schema') continue
      const id = el.getAttribute('id')
      if (!id) continue
      const fields = new Set<string>()
      for (const field of children(el, 'SimpleField')) {
        const name = field.getAttribute('name')
        if (name && field.getAttribute('type')?.toLowerCase() === 'string') fields.add(name)
      }
      schemas.set('#' + id, fields)
    }
  }
  visit(root)
  return schemas
}

/** Keep the Earth reader's field extraction, then infer numbers only for untyped or numeric fields. */
function kmlMeasurements(mark: Xml, schemas: Map<string, Set<string>>) {
  const fields = attributes(mark)
  const strings = new Set<string>()
  for (const entry of children(child(mark, 'ExtendedData'), 'SchemaData')) {
    const names = schemas.get(entry.getAttribute('schemaUrl') ?? '')
    if (!names) continue
    for (const field of children(entry, 'SimpleData')) {
      const name = field.getAttribute('name')
      if (name && names.has(name)) strings.add(name)
    }
  }
  return Object.fromEntries(
    Object.entries(fields).map(([key, raw]) => [key, strings.has(key) ? raw : importedValue(key, raw)]),
  )
}

/** Vector conversion only. Count non-vector features too so imagery cannot disappear silently. */
export function parseKmlText(text: string): { collection: GeoJSON.FeatureCollection; skipped: number } {
  const features: GeoJSON.Feature[] = []
  let skipped = 0
  let root: Xml
  try {
    root = parseXml(text)
  } catch (e) {
    throw new GeoFileImportError(e instanceof Error ? e.message : 'Invalid KML.')
  }
  const schemas = kmlStringFields(root)
  function walk(parent: Xml, path: string[], time: Record<string, string>) {
    for (const el of children(parent)) {
      const name = value(el, 'name')
      const stamp = value(child(el, 'TimeStamp'), 'when'),
        span = child(el, 'TimeSpan')
      const when = stamp ? { timestamp: stamp } : span ? { begin: value(span, 'begin'), end: value(span, 'end') } : time
      if (el.localName === 'Folder' || el.localName === 'Document') {
        walk(el, el.localName === 'Folder' && name ? [...path, name] : path, when)
      } else if (el.localName === 'Placemark') {
        const { result, invalid } = parts(el, true)
        // A malformed component changes a placemark's coverage. Skip the whole observation.
        if (
          invalid ||
          !result.length ||
          result.some(({ tags }) => tags.some((tag) => /[^\d+.,\sEe-]/.test(tag.textContent ?? '')))
        ) {
          skipped++
          continue
        }
        const properties: Record<string, unknown> = {
          ...when,
          ...(path.length ? { folder: path.join(' / ') } : {}),
          ...kmlMeasurements(el, schemas),
        }
        if (name) properties.name = name
        const description = value(el, 'description')
        if (description)
          properties.description = description
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        const geometries = result.map(({ geometry }) => {
          // Preserve the existing two-dimensional convention for zero-height points.
          if (geometry.type === 'Point' && geometry.coordinates[2] === 0) geometry.coordinates.pop()
          return geometry
        })
        const geometry: GeoJSON.Geometry =
          geometries.length === 1 ? geometries[0] : { type: 'GeometryCollection', geometries }
        const id = el.getAttribute('id')
        features.push({ type: 'Feature', geometry, properties, ...(id ? { id } : {}) })
      } else if (['GroundOverlay', 'ScreenOverlay', 'PhotoOverlay', 'NetworkLink', 'Tour'].includes(el.localName!))
        skipped++
    }
  }
  walk(root, [], {})
  if (!features.length)
    throw new GeoFileImportError(
      'No placemarks with geometry were found in this KML. Open it in the mission workbench Earth panel to view overlays and links.',
    )
  normalizeMissingNumbers(features)
  const result = toFeatureCollection({ type: 'FeatureCollection', features })
  return { collection: result.collection, skipped: skipped + result.skipped }
}

/**
 * The KML inside a KMZ: its `doc.kml`, else the first `.kml` at the shallowest level, as Google Earth
 * reads one. Pictures and other files in the archive are not read.
 */
export function kmlFromKmz(bytes: Uint8Array): string {
  let entries: Record<string, Uint8Array>
  try {
    inspectLocalZip(bytes, { maxFileBytes: 32 * 1024 * 1024 })
    entries = unzipSync(bytes, { filter: (file) => /\.kml$/i.test(file.name) })
  } catch {
    throw new GeoFileImportError('This KMZ could not be unzipped.')
  }
  const names = Object.keys(entries).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
  const name = names.find((n) => /(^|\/)doc\.kml$/i.test(n)) ?? names[0]
  if (!name) throw new GeoFileImportError('This KMZ holds no KML file.')
  return new TextDecoder().decode(entries[name])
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
  if (lowerName.endsWith('.kmz')) return { name, ...parseKmlText(kmlFromKmz(new Uint8Array(await file.arrayBuffer()))) }
  if (lowerName.endsWith('.csv')) return { name, ...parseCsvText(await file.text()) }
  if (/\.(shp|dbf|prj|cpg|shx)$/i.test(lowerName))
    throw new GeoFileImportError(
      `${file.name} is one part of a shapefile. Add its .shp, .dbf and .prj together (or the whole folder), or zip them.`,
    )
  throw new GeoFileImportError(`${file.name} is not a supported format. Use ${GEO_FILE_FORMATS}.`)
}

export interface ReadGeoFiles {
  /** One a file or shapefile layer that read, in the order given. */
  collections: ImportedCollection[]
  /** `name: reason` for each file or layer that did not. */
  failures: string[]
  /** ArcGIS's index, metadata and lock files beside a shapefile, passed over by name. */
  passedOver: string[]
  /** Files that are not a vector format (a LAZ, a GeoTIFF), for the caller to use or name. */
  unread: File[]
}

/**
 * Reads files picked or dropped together, a folder's contents included: a loose shapefile's .shp,
 * .dbf, .prj and .cpg are joined into one layer by name (`shapefileParts.ts`) and reprojected from
 * its .prj, ArcGIS's .shx, .sbn, .sbx, .shp.xml and lock files are passed over, and every other
 * readable file is read on its own. A layer missing its .shp or .prj fails with that reason.
 */
export async function readGeoFiles(files: readonly File[]): Promise<ReadGeoFiles> {
  const { layers, extras, others } = groupShapefileParts(files, (file) => file.webkitRelativePath || file.name)
  const result: ReadGeoFiles = { collections: [], failures: [], passedOver: extras.map((f) => f.name), unread: [] }
  for (const layer of layers) {
    const problem = shapefileLayerProblem(layer)
    if (problem || !layer.shp || !layer.prj) {
      result.failures.push(problem ?? `${layer.name}: a shapefile part is missing.`)
      continue
    }
    try {
      const shp = (await import('shpjs')).default
      const parsed = await shp({
        shp: await layer.shp.arrayBuffer(),
        dbf: layer.dbf ? await layer.dbf.arrayBuffer() : undefined,
        prj: await layer.prj.text(),
        cpg: layer.cpg ? await layer.cpg.text() : undefined,
      })
      const read = toFeatureCollection(parsed)
      if (!read.collection.features.length) throw new GeoFileImportError('The shapefile has no features with geometry.')
      result.collections.push({ name: baseName(layer.shp.name), ...read })
    } catch (error) {
      result.failures.push(
        `${layer.shp.name}: ${error instanceof GeoFileImportError ? error.message : 'could not be read as a shapefile.'}`,
      )
    }
  }
  for (const file of others) {
    if (!READABLE.test(file.name)) {
      result.unread.push(file)
      continue
    }
    try {
      result.collections.push(await readGeoFile(file))
    } catch (error) {
      result.failures.push(
        `${file.name}: ${error instanceof GeoFileImportError ? error.message : 'could not be read.'}`,
      )
    }
  }
  return result
}
