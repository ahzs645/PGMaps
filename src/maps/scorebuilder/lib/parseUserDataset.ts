import { parseCsvRows } from '@/lib/parseCsv'
import { DEFAULT_LOCALE } from '@/lib/format'

export const MAX_USER_DATASET_FEATURES = 50_000
export const MAX_USER_DATASET_FILE_BYTES = 25 * 1024 * 1024

export interface ParsedUserDataset {
  collection: GeoJSON.FeatureCollection
  format: 'geojson' | 'csv'
  featureCount: number
  propertyKeys: string[]
  warnings: string[]
}

const LATITUDE_COLUMNS = ['latitude', 'lat', 'y', 'ycoord', 'y_coord']
const LONGITUDE_COLUMNS = ['longitude', 'lon', 'lng', 'long', 'x', 'xcoord', 'x_coord']

export function parseUserDatasetText(text: string, fileName: string): ParsedUserDataset {
  const lower = fileName.toLowerCase()
  if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
    return parseCsvDataset(text, lower.endsWith('.tsv') ? '\t' : ',')
  }
  return parseGeoJsonDataset(text)
}

function parseGeoJsonDataset(text: string): ParsedUserDataset {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('File is not valid JSON. Upload a GeoJSON FeatureCollection or a CSV with lat/lon columns.')
  }

  const candidate = parsed as { type?: string; features?: unknown; geometry?: unknown }
  let features: GeoJSON.Feature[]
  if (candidate?.type === 'FeatureCollection' && Array.isArray(candidate.features)) {
    features = candidate.features as GeoJSON.Feature[]
  } else if (candidate?.type === 'Feature' && candidate.geometry) {
    features = [parsed as GeoJSON.Feature]
  } else {
    throw new Error('JSON file must be a GeoJSON FeatureCollection or Feature.')
  }

  const warnings: string[] = []
  if (features.length > MAX_USER_DATASET_FEATURES) {
    warnings.push(
      `Dataset truncated to the first ${MAX_USER_DATASET_FEATURES.toLocaleString(DEFAULT_LOCALE)} features.`,
    )
    features = features.slice(0, MAX_USER_DATASET_FEATURES)
  }

  // Spatial-join operations work on points; non-point geometries are collapsed to a
  // representative point (first coordinate average) so they can still be counted.
  let convertedGeometries = 0
  let dropped = 0
  const pointFeatures: GeoJSON.Feature<GeoJSON.Point>[] = []
  for (const feature of features) {
    if (!feature || typeof feature !== 'object' || !feature.geometry) {
      dropped += 1
      continue
    }
    if (feature.geometry.type === 'Point') {
      const [lng, lat] = feature.geometry.coordinates
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
        dropped += 1
        continue
      }
      pointFeatures.push(feature as GeoJSON.Feature<GeoJSON.Point>)
      continue
    }
    const representative = representativePoint(feature.geometry)
    if (!representative) {
      dropped += 1
      continue
    }
    convertedGeometries += 1
    pointFeatures.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: representative },
      properties: feature.properties ?? {},
    })
  }

  if (!pointFeatures.length) throw new Error('No usable point features found in the file.')
  if (convertedGeometries > 0) {
    warnings.push(
      `${convertedGeometries.toLocaleString(DEFAULT_LOCALE)} non-point geometries were reduced to representative points.`,
    )
  }
  if (dropped > 0)
    warnings.push(`${dropped.toLocaleString(DEFAULT_LOCALE)} features without usable geometry were skipped.`)

  return {
    collection: { type: 'FeatureCollection', features: pointFeatures },
    format: 'geojson',
    featureCount: pointFeatures.length,
    propertyKeys: collectPropertyKeys(pointFeatures),
    warnings,
  }
}

// Number('') is zero. A missing coordinate must never put an observation on the equator.
function numberCoordinate(cell: string | undefined) {
  return cell?.trim() ? Number(cell) : NaN
}

function parseCsvDataset(text: string, delimiter: string): ParsedUserDataset {
  const rows = parseCsvRows(text, { delimiter })
  if (rows.length < 2) throw new Error('CSV needs a header row and at least one data row.')

  const header = rows[0].map((cell) => cell.trim())
  const normalized = header.map((cell) => cell.toLowerCase().replace(/[^a-z_]/g, ''))
  const latIndex = normalized.findIndex((cell) => LATITUDE_COLUMNS.includes(cell))
  const lngIndex = normalized.findIndex((cell) => LONGITUDE_COLUMNS.includes(cell))
  if (latIndex < 0 || lngIndex < 0) {
    throw new Error(
      `CSV needs latitude/longitude columns (looked for ${LATITUDE_COLUMNS.join(', ')} and ${LONGITUDE_COLUMNS.join(', ')}).`,
    )
  }

  const warnings: string[] = []
  let dropped = 0
  const features: GeoJSON.Feature<GeoJSON.Point>[] = []
  for (const row of rows.slice(1)) {
    if (features.length >= MAX_USER_DATASET_FEATURES) {
      warnings.push(`Dataset truncated to the first ${MAX_USER_DATASET_FEATURES.toLocaleString(DEFAULT_LOCALE)} rows.`)
      break
    }
    const lat = numberCoordinate(row[latIndex])
    const lng = numberCoordinate(row[lngIndex])
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      dropped += 1
      continue
    }
    const properties: Record<string, string | number> = {}
    header.forEach((column, index) => {
      if (index === latIndex || index === lngIndex || !column) return
      const raw = (row[index] ?? '').trim()
      if (raw === '') return
      const numeric = Number(raw)
      properties[column] = Number.isFinite(numeric) && raw !== '' ? numeric : raw
    })
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties })
  }

  if (!features.length) throw new Error('No rows with valid coordinates found in the CSV.')
  if (dropped > 0)
    warnings.push(`${dropped.toLocaleString(DEFAULT_LOCALE)} rows with invalid coordinates were skipped.`)

  return {
    collection: { type: 'FeatureCollection', features },
    format: 'csv',
    featureCount: features.length,
    propertyKeys: collectPropertyKeys(features),
    warnings,
  }
}

function representativePoint(geometry: GeoJSON.Geometry): [number, number] | null {
  if (geometry.type === 'GeometryCollection') {
    for (const member of geometry.geometries) {
      const result = representativePoint(member)
      if (result) return result
    }
    return null
  }
  const flat = flattenPositions(geometry.coordinates)
  if (!flat.length) return null
  const sum = flat.reduce<[number, number]>((acc, [lng, lat]) => [acc[0] + lng, acc[1] + lat], [0, 0])
  const lng = sum[0] / flat.length
  const lat = sum[1] / flat.length
  return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null
}

function flattenPositions(coordinates: unknown): Array<[number, number]> {
  if (!Array.isArray(coordinates)) return []
  if (coordinates.length >= 2 && typeof coordinates[0] === 'number' && typeof coordinates[1] === 'number') {
    return [[coordinates[0], coordinates[1]]]
  }
  return coordinates.flatMap((entry) => flattenPositions(entry))
}

function collectPropertyKeys(features: GeoJSON.Feature[]): string[] {
  const keys = new Set<string>()
  for (const feature of features.slice(0, 2000)) {
    Object.keys(feature.properties ?? {}).forEach((key) => keys.add(key))
  }
  return Array.from(keys).slice(0, 64)
}
