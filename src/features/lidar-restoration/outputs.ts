import proj4 from 'proj4'
import { csrsUtmZone, projectionDefinition } from '@/lib/geo/projectedCrs'
import { writeGeoTiff, type TiffCodecs, type TiffFormat } from '@/lib/geotiff/writeGeoTiff'
import { GROUND_CLASSES, GROUND_COLORS } from '@/lib/lidar/groundClasses'
import {
  SCRIP_SOURCE,
  type Grid,
  type ConfidenceRaster,
  type Raster,
  type RestorationResult,
  type AnalysisResult,
} from './model'
import { ALL_PRODUCTS as PRODUCTS, analysisRaster, type AnalysisProduct as Product } from './products'
import { PEM_STRUCTURE_METHOD } from './pemStructure'

export { csrsUtmZone, projectionDefinition }

export function toWgs84(epsg: number, xy: [number, number]): [number, number] {
  return proj4(projectionDefinition(epsg), 'EPSG:4326', xy) as [number, number]
}
export function rasterCorners(g: Grid, epsg: number): [number, number][] {
  const east = g.west + g.width * g.cellM,
    south = g.north - g.height * g.cellM
  return [
    [g.west, g.north],
    [east, g.north],
    [east, south],
    [g.west, south],
  ].map((xy) => toWgs84(epsg, xy as [number, number]))
}
export function rasterStats(r: Raster | ConfidenceRaster) {
  let count = 0,
    min = Infinity,
    max = -Infinity,
    sum = 0
  for (const v of r.values)
    if (Number.isFinite(v)) {
      count++
      min = Math.min(min, v)
      max = Math.max(max, v)
      sum += v
    }
  return {
    count,
    missing: r.values.length - count,
    min: count ? min : null,
    max: count ? max : null,
    mean: count ? sum / count : null,
  }
}
/** Exactly preserve class codes and fractional elevations. A vertical CRS applies only to the DEM. */
export function rasterGeoTiff(
  result: AnalysisResult,
  product: Product,
  format: TiffFormat = { codec: 'deflate' },
  codecs?: TiffCodecs,
): ArrayBuffer {
  const r = analysisRaster(result, product)
  const info = PRODUCTS[product]
  const file = writeGeoTiff(
    {
      ...r,
      cellX: r.cellM,
      cellY: r.cellM,
      epsg: result.epsg,
      verticalEpsg: product === 'terrain' ? (result.verticalEpsg ?? undefined) : undefined,
      nodata: product === 'confidence' ? 0 : NaN,
      description: info.label + '. ' + info.description,
      unit: info.unit,
    },
    format,
    undefined,
    codecs,
  )
  return file.buffer as ArrayBuffer
}
export function restorationManifest(result: AnalysisResult) {
  const terrainOnly = result.mode === 'terrain'
  return {
    schema: terrainOnly ? 'pgmaps-lidar-terrain-v1' : 'pgmaps-lidar-restoration-v1',
    mode: result.mode,
    passes: terrainOnly ? 1 : 2,
    timingsMs: result.timingsMs,
    method: terrainOnly ? 'ground-cell-mean-v1' : 'ground-cell-mean-bilinear-v1',
    sourceMethod: SCRIP_SOURCE,
    structuralMethod: terrainOnly ? undefined : PEM_STRUCTURE_METHOD,
    horizontalEpsg: result.epsg,
    verticalEpsg: result.verticalEpsg,
    options: result.options,
    sources: result.sources,
    counts: result.counts,
    limitations: terrainOnly
      ? [
          'Class 2 ground means exclude withheld returns. Three local gap-filling passes can extend support beyond observed cells.',
          'Coordinates and elevations must use metres. No datum conversion is performed. Gaps and boundaries can truncate drainage.',
        ]
      : [
          'Screening approximation: ground-cell means with three local gap passes, not lidR ground TIN. No exact R parity claimed.',
          'Noise classes 7/18 and withheld returns are excluded. Height statistics use bilinear terrain and all remaining returns.',
          'Density divides by full cell area, including boundary cells. No returns is NoData; observed zero is zero.',
          'Vegetation metrics require terrain support for every accepted return in a cell. Mean height requires all first returns supported.',
          'Strata are return percentages, not biomass, species, stem counts or field-verified restoration suitability.',
          'Vertical heights must be metres. No vertical datum conversion, ground reclassification, thinning or overlap deduplication is performed.',
        ],
    products: Object.fromEntries(
      Object.entries(result.rasters).map(([id, r]) => [
        id,
        {
          ...PRODUCTS[id as Product],
          west: r.west,
          north: r.north,
          cellM: r.cellM,
          width: r.width,
          height: r.height,
          ...(id === 'confidence'
            ? {
                extent: 'Full rectangular terrain grid, including empty margins',
                classes: GROUND_CLASSES.map((label, i) => ({
                  value: i + 1,
                  label,
                  color: GROUND_COLORS[i],
                  cells: [
                    result.counts.observed,
                    result.counts.filled,
                    r.values.length - result.counts.observed - result.counts.filled,
                  ][i],
                })),
              }
            : rasterStats(r)),
        },
      ]),
    ),
  }
}
/** Cell footprints, not dissolved height classes. Bounded so accidental million-feature exports fail early. */
export function meanHeightPolygons(result: RestorationResult): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  const g = result.rasters.meanHeight
  if (rasterStats(g).count > 50_000)
    throw Error('Mean-height polygons exceed 50,000 cells. Export the GeoTIFF or use a larger mean-height cell size.')
  const features: GeoJSON.Feature<GeoJSON.Polygon>[] = []
  g.values.forEach((v, i) => {
    if (!Number.isFinite(v)) return
    const x = g.west + (i % g.width) * g.cellM,
      y = g.north - Math.floor(i / g.width) * g.cellM
    const ring = [
      [x, y],
      [x, y - g.cellM],
      [x + g.cellM, y - g.cellM],
      [x + g.cellM, y],
      [x, y],
    ].map((xy) => toWgs84(result.epsg, xy as [number, number]))
    features.push({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [ring] },
      properties: { mean_first_height_m: v, cell_m: g.cellM, source_epsg: result.epsg },
    })
  })
  return { type: 'FeatureCollection', features }
}
export async function restorationZip(result: AnalysisResult, format?: TiffFormat, codecs?: TiffCodecs): Promise<Blob> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  for (const product of Object.keys(result.rasters) as Product[])
    zip.file(`${product}.tif`, rasterGeoTiff(result, product, format, codecs))
  zip.file('manifest.json', JSON.stringify(restorationManifest(result), null, 2))
  return zip.generateAsync({ type: 'blob', compression: 'STORE' })
}
