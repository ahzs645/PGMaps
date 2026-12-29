/** Bare ground read from a GeoTIFF a person opens, or a study's own. Free of DOM access and network. */
import type { SurfaceGrid } from '@pgmaps/geo-toolkit/analysis/surface-grid'
import { projectedCrsDefinition } from '@/lib/geo/projectedCrs'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import { CreekError } from './network'

/** Cells kept, the most `routeSurface`'s callers use. A finer file is thinned to fit. */
const MOST_CELLS = 4_194_304
/** Cells read before thinning: 64 million is an 8 km square at 1 m. */
const MOST_READ = 64_000_000

export interface Ground {
  grid: SurfaceGrid
  /** Its map projection's EPSG code, or null for a made-up sheet of metres. */
  epsg: number | null
}

/** Reads one band of elevations in metres. Throws a `CreekError` a person can act on. */
export async function readGround(file: ArrayBuffer): Promise<Ground> {
  const { fromArrayBuffer } = await openGeoTiffModule()
  const image = await fromArrayBuffer(file)
    .then((tiff) => tiff.getImage())
    .catch(() => {
      throw new CreekError('That file could not be read as a GeoTIFF.')
    })
  const keys = image.getGeoKeys() as { ProjectedCSTypeGeoKey?: number; VerticalUnitsGeoKey?: number } | null
  const epsg = keys?.ProjectedCSTypeGeoKey ?? 0
  if (!projectedCrsDefinition(epsg))
    throw new CreekError(
      'The terrain must be in a map projection measured in metres, such as UTM. Save it in one first.',
    )
  if (keys?.VerticalUnitsGeoKey === 9002 || keys?.VerticalUnitsGeoKey === 9003)
    throw new CreekError('The terrain’s elevations are in feet. Convert them to metres first.')
  if (image.getSamplesPerPixel() !== 1)
    throw new CreekError('That file is a picture, not terrain. Choose a file with one band of elevations.')
  const [cellM, down] = image.getResolution()
  if (!(cellM > 0) || Math.abs(Math.abs(down) - cellM) > cellM * 1e-3)
    throw new CreekError('The terrain’s cells are not square, so distances on it would be wrong.')
  const [wide, high] = [image.getWidth(), image.getHeight()]
  if (wide * high > MOST_READ)
    throw new CreekError('That terrain has over 64 million cells. Cut it down to the creek’s valley first.')
  const thin = Math.max(1, Math.ceil(Math.sqrt((wide * high) / MOST_CELLS)))
  const [width, height] = [Math.floor(wide / thin), Math.floor(high / thin)]
  if (Math.min(width, height) < 3) throw new CreekError('That terrain is too small to hold a creek.')
  const read = (await image.readRasters({ interleave: true })) as unknown as ArrayLike<number>
  const missing = image.getGDALNoData()
  const values = new Float64Array(width * height)
  const middle = thin >> 1
  let known = 0
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++) {
      const value = read[(row * thin + middle) * wide + col * thin + middle]
      const real = Number.isFinite(value) && value !== missing && value > -1000 && value < 10000
      values[row * width + col] = real ? value : NaN
      if (real) known++
    }
  if (!known) throw new CreekError('That terrain has no elevations in it.')
  // A file may place its cells by their corner or by their middle; geotiff gives the corner for the first.
  const corner = image.pixelIsArea() ? 0.5 : 0
  const [west, north] = image.getOrigin()
  const at = (middle + corner) * cellM
  return { grid: { origin: [west + at, north - at], cellM: cellM * thin, width, height, values }, epsg }
}
