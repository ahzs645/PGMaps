import type { GeoTIFFImage } from 'geotiff'
import { isMetricCrs } from '@/lib/geo/projectedCrs'
import { TERRAIN_NODATA } from '@/lib/lidar/whiteboxTerrain'
import { rasterNoData, terrainGridIssue } from '@/lib/lidar/terrainGrid'
import { windowCorners } from '@/lib/rasterSources/window'
import { MAX_CATCHMENT_CELLS } from '@/lib/watershed/catchments'
import { cellIndexAt, type Coordinate, type SurfaceGrid } from '@/lib/watershed/surfaceGrid'

export const CROP_SIDE = Math.floor(Math.sqrt(MAX_CATCHMENT_CELLS))
const MAX_SIDE = 8192

/** Read only the requested native-resolution window. The grid origin is the first cell's centre,
 * whereas GeoTIFF and the four corners for the map refer to outer edges. */
export async function readTerrain(image: GeoTIFFImage, crop: boolean, outlet: Coordinate | null) {
  const keys = image.getGeoKeys() ?? {}
  const epsg = Number(keys.ProjectedCSTypeGeoKey)
  if (!isMetricCrs(epsg) || keys.GTModelTypeGeoKey === 2)
    throw Error('Use a projected DEM in BC Albers or UTM with a supported EPSG code.')
  const metadata = image.getGDALMetadata(0)
  if (
    image.getSamplesPerPixel() !== 1 ||
    /canopy height|\bCHM\b|\bDSM\b|ground support|terrain confidence/i.test(metadata?.DESCRIPTION ?? '')
  )
    throw Error(
      'Choose one bare-earth elevation band. Canopy, surface and confidence layers cannot represent drainage.',
    )
  if (
    (metadata?.UNITTYPE && !/^(m|metres?|meters?)$/i.test(metadata.UNITTYPE)) ||
    (keys.VerticalUnitsGeoKey && keys.VerticalUnitsGeoKey !== 9001) ||
    (keys.ProjLinearUnitsGeoKey && keys.ProjLinearUnitsGeoKey !== 9001)
  )
    throw Error('Use a DEM with horizontal coordinates and elevations in metres.')
  const [left, top] = image.getOrigin()
  const [cellM, dy] = image.getResolution()
  if (
    !Number.isFinite(left) ||
    !Number.isFinite(top) ||
    cellM !== -dy ||
    image.getFileDirectory().ModelTransformation ||
    keys.GTRasterTypeGeoKey === 2
  )
    throw Error('Use a north-up pixel-is-area DEM with square cells up to 5 m.')
  const sourceWidth = image.getWidth(),
    sourceHeight = image.getHeight()
  const width = crop ? Math.min(CROP_SIDE, sourceWidth) : sourceWidth
  const height = crop ? Math.min(CROP_SIDE, sourceHeight) : sourceHeight
  if (width * height > MAX_CATCHMENT_CELLS || Math.max(width, height) > MAX_SIDE)
    throw Error(
      'This grid exceeds 4,194,304 cells or 8,192 on one side. Enable the cropped window or use a smaller DEM.',
    )
  const issue = terrainGridIssue(width, height, cellM)
  if (issue) throw Error(issue)
  const start = (centre: number, size: number, held: number) =>
    Math.max(0, Math.min(size - held, Math.floor(centre - held / 2)))
  const col = start(outlet ? (outlet[0] - left) / cellM : sourceWidth / 2, sourceWidth, width)
  const row = start(outlet ? (top - outlet[1]) / cellM : sourceHeight / 2, sourceHeight, height)
  const west = left + col * cellM,
    north = top - row * cellM
  const corners = windowCorners({ epsg, width, height, corner: [west, north], cell: [cellM, -cellM] })
  if (!corners.every(([lon, lat]) => Math.abs(lon) <= 180 && Math.abs(lat) < 85.05))
    throw Error('The DEM corners are outside the map. Check its EPSG code and bounds.')
  const nodata = rasterNoData(image.getGDALNoData(), image.getSampleFormat(0), image.getBitsPerSample(0))
  const scale = Number(metadata?.SCALE ?? 1),
    offset = Number(metadata?.OFFSET ?? 0)
  if (!Number.isFinite(scale) || scale === 0 || !Number.isFinite(offset))
    throw Error('Invalid DEM band scale or offset.')
  const [band] = await image.readRasters({ samples: [0], window: [col, row, col + width, row + height] })
  if (typeof band === 'number') throw Error('Expected a single DEM band.')
  let valid = 0
  const values = Float64Array.from(band, (raw) => {
    if (!Number.isFinite(raw) || raw === nodata) return NaN
    const z = raw * scale + offset
    if (!Number.isFinite(z) || z === TERRAIN_NODATA)
      throw Error('Invalid elevation or collision with the Whitebox NoData value of −9999 m.')
    valid++
    return z
  })
  if (!valid) throw Error('This window contains no ground elevations.')
  const grid: SurfaceGrid = { width, height, cellM, origin: [west + cellM / 2, north - cellM / 2], values }
  if (outlet && !Number.isFinite(values[cellIndexAt(grid, ...outlet)]))
    throw Error('The outlet is outside valid ground. Check the DEM’s projected coordinates.')
  const vertical = Number(keys.VerticalCSTypeGeoKey)
  const verticalEpsg = vertical > 0 && vertical < 32767 ? vertical : undefined
  return {
    grid,
    info: {
      width,
      height,
      cellM,
      west,
      north,
      epsg,
      verticalEpsg,
      valid,
      corners,
      origin: grid.origin,
      sourceWidth,
      sourceHeight,
      row,
      col,
      scale,
      offset,
      nodata,
    },
  }
}

export type TerrainInfo = Awaited<ReturnType<typeof readTerrain>>['info']
