/**
 * Bringing outside geometry onto the page: zipped shapefiles, GeoJSON, and
 * anything already parsed into feature collections.
 *
 * Polygons become assessable blocks and lines become candidate road
 * centrelines, so one drop of a planning package can supply both sides of a
 * visibility run.
 */

import { blockNames, featureName, planningIds, type BlockPlanningIds } from '@/lib/featureNames'
import { groupShapefileParts, SHAPEFILE_PART, shapefileLayerProblem } from '@/lib/shapefileParts'
import { polygonAreaMeters, type PolygonGeometry } from './visibility'

// Block names and planning ids are shared (`src/lib/featureNames.ts`); kept here for this page's imports.
export { featureGroup, featureName, planningIds, type BlockPlanningIds } from '@/lib/featureNames'

export type ImportedPolygon = {
  name: string
  geometry: PolygonGeometry
  areaMeters: number
  /** Planning identifiers the attributes carried, for the block summary. */
  planning?: BlockPlanningIds
}

export type ImportedLine = {
  name: string
  coordinates: Array<[number, number]>
}

export type ImportedGeometry = {
  polygons: ImportedPolygon[]
  lines: ImportedLine[]
  /** Features that carried no polygon or line geometry. */
  skippedCount: number
}

function isPosition(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1]) &&
    Math.abs(value[0]) <= 180 &&
    Math.abs(value[1]) <= 90
  )
}

/** Accepts a Feature, FeatureCollection, geometry, or an array of any of those. */
export function toFeatures(input: unknown): GeoJSON.Feature[] {
  if (Array.isArray(input)) return input.flatMap(toFeatures)
  if (!input || typeof input !== 'object') return []

  const node = input as { type?: string; features?: unknown; geometry?: unknown; geometries?: unknown }
  if (node.type === 'FeatureCollection' && Array.isArray(node.features)) {
    return node.features.flatMap(toFeatures)
  }
  if (node.type === 'Feature') return [input as GeoJSON.Feature]
  if (node.type === 'GeometryCollection' && Array.isArray(node.geometries)) {
    return node.geometries.flatMap((geometry) => toFeatures({ type: 'Feature', geometry, properties: {} }))
  }
  if (typeof node.type === 'string') {
    return [{ type: 'Feature', geometry: input as GeoJSON.Geometry, properties: {} }]
  }
  return []
}

/** Splits features into polygons and lines, dropping anything else. */
export function collectImportedGeometry(input: unknown, namePrefix = 'Polygon'): ImportedGeometry {
  const features = toFeatures(input)
  const polygons: ImportedPolygon[] = []
  const polygonProperties: Array<Record<string, unknown>> = []
  const lines: ImportedLine[] = []
  let skippedCount = 0

  features.forEach((feature, index) => {
    const geometry = feature.geometry
    const properties = (feature.properties ?? {}) as Record<string, unknown>

    if (geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon') {
      const planning = planningIds(properties)
      polygonProperties.push(properties)
      polygons.push({
        // Named once the whole collection is read: an unnamed block is numbered within its area.
        name: '',
        geometry,
        areaMeters: polygonAreaMeters(geometry),
        ...(planning ? { planning } : {}),
      })
      return
    }

    if (geometry?.type === 'LineString' || geometry?.type === 'MultiLineString') {
      const parts = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates
      let added = false
      for (const part of parts) {
        const coordinates = part.filter(isPosition).map(([lng, lat]) => [lng, lat] as [number, number])
        if (coordinates.length < 2) continue
        lines.push({ name: featureName(properties, lines.length, 'Road'), coordinates })
        added = true
      }
      if (!added) skippedCount += 1
      return
    }

    skippedCount += index >= 0 ? 1 : 0
  })

  const names = blockNames(polygonProperties, namePrefix)
  polygons.forEach((polygon, index) => {
    polygon.name = names[index]
  })

  return { polygons, lines, skippedCount }
}

/**
 * Reads a dropped file. A `.zip` goes through shpjs, which also reprojects via
 * the shapefile's `.prj` — BC planning data usually arrives in BC Albers, and
 * without the projection file its coordinates land in the ocean off Africa.
 */
export const readShapeFile = async (file: File): Promise<ImportedGeometry> =>
  collectImportedGeometry(await readShapeData(file))

/** The same file with every attribute it carries, for a reader that takes more than names and outlines. */
async function readShapeData(file: File): Promise<unknown> {
  const lowerName = file.name.toLowerCase()

  if (SHAPEFILE_PART.test(lowerName))
    throw new Error(
      `${file.name} is one part of a shapefile. Add its .shp, .dbf and .prj together, or zip them and import the .zip.`,
    )

  if (lowerName.endsWith('.zip')) {
    // Loaded on demand so the shapefile parser stays out of the page bundle.
    const shp = (await import('shpjs')).default
    return shp(await file.arrayBuffer())
  }

  if (lowerName.endsWith('.json') || lowerName.endsWith('.geojson')) {
    return JSON.parse(await file.text())
  }

  throw new Error('Drop a zipped shapefile (.zip) or a GeoJSON file (.geojson)')
}

/** What a file picker for shapes offers: GeoJSON, a zipped shapefile, or a loose one's parts. */
export const SHAPE_FILE_ACCEPT = '.zip,.geojson,.json,.shp,.dbf,.prj,.cpg,.shx'

export type ImportedFiles = ImportedGeometry & {
  /** What the blocks name as their source: the file, the shapefile's .shp, or a count of files. */
  sourceName: string
}

/**
 * Reads files picked or dropped together. A loose shapefile arrives as its parts: the .shp, .dbf,
 * .prj and .cpg of one layer are joined by name and read as the zip of them would be, and what
 * ArcGIS keeps beside them (index, spatial index, metadata, lock files) is passed over. A .shp
 * without its .prj is refused: its coordinates are in a projection nothing names, and read as
 * longitude and latitude they land nowhere near BC. Zips and GeoJSON in the set are read one by one.
 */
export async function readShapeFiles(files: readonly File[]): Promise<ImportedFiles> {
  const { data, sourceName } = await readShapeSets(files)
  const read = data.map((set) => collectImportedGeometry(set))
  return {
    polygons: read.flatMap((geometry) => geometry.polygons),
    lines: read.flatMap((geometry) => geometry.lines),
    skippedCount: read.reduce((sum, geometry) => sum + geometry.skippedCount, 0),
    sourceName,
  }
}

/** The features of files picked together, as `readShapeFiles` reads them, with every attribute kept. */
export async function readShapeFeatures(files: readonly File[]): Promise<{
  features: GeoJSON.Feature[]
  sourceName: string
}> {
  const { data, sourceName } = await readShapeSets(files)
  return { features: data.flatMap(toFeatures), sourceName }
}

async function readShapeSets(files: readonly File[]): Promise<{ data: unknown[]; sourceName: string }> {
  // Parts joined into layers by name, ArcGIS's extras passed over (`src/lib/shapefileParts.ts`).
  const { layers, others } = groupShapefileParts(files)

  const data: unknown[] = []
  const names: string[] = []
  for (const parts of layers) {
    const problem = shapefileLayerProblem(parts)
    if (problem || !parts.shp || !parts.prj) throw new Error(problem ?? 'A shapefile part is missing.')
    const shp = (await import('shpjs')).default
    data.push(
      await shp({
        shp: await parts.shp.arrayBuffer(),
        dbf: parts.dbf ? await parts.dbf.arrayBuffer() : undefined,
        prj: await parts.prj.text(),
        cpg: parts.cpg ? await parts.cpg.text() : undefined,
      }),
    )
    names.push(parts.shp.name)
  }
  for (const file of others) {
    data.push(await readShapeData(file))
    names.push(file.name)
  }

  if (data.length === 0)
    throw new Error(
      'None of these files hold shapes. Add a zipped shapefile, a .shp with its .dbf and .prj, or GeoJSON.',
    )
  return { data, sourceName: names.length === 1 ? names[0] : `${names.length} files` }
}
