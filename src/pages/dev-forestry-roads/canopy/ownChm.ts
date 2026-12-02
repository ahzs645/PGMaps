/**
 * A canopy height model the person loads from their own files (a LidarBC CHM, a licensee's, a drone
 * survey's): each GeoTIFF read through `Blob` slices (`blobTiff`), from the coarsest of its images
 * that still shows its cells (an overview where the file has one), on its own grid in its own CRS.
 * Kept for the session only, never in the project file. Display only: the corridor read and the
 * saved files read Meta CHM v2 or ETH.
 */
import { blobTiff } from '@/lib/geotiffBlob'
import { rasterProjection } from '@/lib/forestry/terrain/localRaster'

/** Files loaded at once. */
export const OWN_CHM_MAX_FILES = 12
/** Longest side drawn, px: within every browser's image texture limit. */
export const OWN_CHM_MAX_SIDE = 4096
/** A file read whole past this many cells is refused: load a tile, not a province's mosaic. */
export const OWN_CHM_MAX_SOURCE_CELLS = 64_000_000

export interface OwnCanopyRaster {
  id: string
  name: string
  epsg: number
  /** Outer corner of cell (0, 0) in the file's CRS. */
  corner: [number, number]
  /** Cell size across and down in the file's CRS (down is negative for a north-up file). */
  cell: [number, number]
  width: number
  height: number
  /** Heights in metres; NaN where the file has no data. */
  values: Float32Array
  /** The file's own cell size, when it was read coarser to draw. */
  sourceCell?: [number, number]
}

let loaded = 0

export async function readOwnChm(file: Blob & { name: string }): Promise<OwnCanopyRaster> {
  const tiff = await blobTiff(file)
  const image = await tiff.getImage(0)
  if (image.getSamplesPerPixel() !== 1) throw Error(`${file.name}: use a single-band canopy height model.`)
  if (image.fileDirectory.ModelTransformation)
    throw Error(`${file.name}: reproject a rotated raster to a north-up GeoTIFF first.`)
  const keys = image.getGeoKeys() ?? {}
  const epsg = Number(keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey)
  if (!Number.isInteger(epsg) || epsg === 32767)
    throw Error(`${file.name}: save it with an EPSG code (UTM, BC Albers or WGS 84).`)
  try {
    rasterProjection(epsg)
  } catch {
    throw Error(`${file.name}: EPSG:${epsg} is not one PGMaps reads; use UTM, BC Albers or WGS 84.`)
  }
  if (keys.ProjLinearUnitsGeoKey && keys.ProjLinearUnitsGeoKey !== 9001)
    throw Error(`${file.name}: convert horizontal coordinates to metres first.`)
  if (keys.VerticalUnitsGeoKey && keys.VerticalUnitsGeoKey !== 9001)
    throw Error(`${file.name}: convert heights to metres first.`)
  const [sx, sy] = image.getResolution()
  const origin = image.getOrigin()
  // A point-registered raster's tiepoint is a cell centre; move it out to the corner.
  if (keys.GTRasterTypeGeoKey === 2) {
    origin[0] -= sx / 2
    origin[1] -= sy / 2
  }
  const width = image.getWidth(),
    height = image.getHeight()
  // The coarsest overview whose longest side still reaches the drawn side, else the full image.
  const count = await tiff.getImageCount()
  let source = image
  for (let i = 1; i < count; i++) {
    const overview = await tiff.getImage(i)
    if ((overview.fileDirectory.NewSubfileType ?? 0) & 4) continue
    if (Math.max(overview.getWidth(), overview.getHeight()) >= Math.min(OWN_CHM_MAX_SIDE, Math.max(width, height)))
      source = overview
  }
  if (source === image && width * height > OWN_CHM_MAX_SOURCE_CELLS)
    throw Error(`${file.name}: ${width} × ${height} cells is too large to read whole; clip it to your area first.`)
  const scale = Math.min(1, OWN_CHM_MAX_SIDE / Math.max(source.getWidth(), source.getHeight()))
  const outWidth = Math.max(1, Math.round(source.getWidth() * scale)),
    outHeight = Math.max(1, Math.round(source.getHeight() * scale))
  const [raw] = (await source.readRasters({
    width: outWidth,
    height: outHeight,
    resampleMethod: 'nearest',
    samples: [0],
  })) as unknown as ArrayLike<number>[]
  const noData = image.getGDALNoData()
  const values = new Float32Array(raw.length)
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i]
    // No data, and the large negative fills some tools write without declaring them.
    values[i] = (noData !== null && v === noData) || !Number.isFinite(v) || v < -100 ? NaN : Math.max(0, v)
  }
  const cell: [number, number] = [(sx * width) / outWidth, (sy * height) / outHeight]
  loaded += 1
  return {
    id: `own-chm:${loaded}`,
    name: file.name,
    epsg,
    corner: [origin[0], origin[1]],
    cell,
    width: outWidth,
    height: outHeight,
    values,
    ...(outWidth !== width ? { sourceCell: [sx, sy] as [number, number] } : {}),
  }
}

/** A raster's four outer corners in lon/lat: north-west, north-east, south-east, south-west. */
export function ownChmCorners(raster: OwnCanopyRaster) {
  const projection = rasterProjection(raster.epsg)
  const [x0, y0] = raster.corner
  const x1 = x0 + raster.width * raster.cell[0],
    y1 = y0 + raster.height * raster.cell[1]
  return (
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ] as [number, number][]
  ).map((xy) => projection.inverse(xy) as [number, number]) as [
    [number, number],
    [number, number],
    [number, number],
    [number, number],
  ]
}
