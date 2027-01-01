import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import type { GeoTIFF, GeoTIFFImage } from 'geotiff'
import { projectedCrsDefinition } from '@/lib/geo/projectedCrs'
import { checkAborted, LIMITS } from '../../../imports/types'
import type { Cloud } from '../../cloud'
import { TILE_SIZE_M } from '../../tileMetrics'
import { validCaptureDate } from './imageryDates'

/** North row first, straight RGBA. West and north are outer edges in metres relative to cloud.origin.
 * Both steps are positive. The north edge of row r is north - r * stepY. */
export interface Orthophoto {
  width: number
  height: number
  west: number
  north: number
  stepX: number
  stepY: number
  rgba: Uint8ClampedArray
  /** User-supplied acquisition day. A TIFF timestamp can instead be the export date. */
  date: string | null
}

const MAX_BYTES = 64_000_000
const MAX_PIXELS = 4_194_304
const positiveInt = (n: number) => Number.isSafeInteger(n) && n > 0

export function supportsOrthophoto(cloud: Pick<Cloud, 'crs'>) {
  return projectedCrsDefinition(cloud.crs) !== null
}

/** Reject alternate masks instead of displaying hidden pixels. Ordinary linked overviews are fine. */
async function checkDirectories(tif: GeoTIFF, signal?: AbortSignal) {
  for (let index = 0; index < 16; index++) {
    checkAborted(signal)
    const { fileDirectory, nextIFDByteOffset } = await tif.requestIFD(index)
    const flags = fileDirectory.NewSubfileType ?? 0
    if (flags & 4 || fileDirectory.SubIFDs?.length)
      throw Error('Export internal masks or nested images as a single RGBA GeoTIFF with an alpha band.')
    if (index && !(flags & 1)) throw Error('Choose a single-image GeoTIFF.')
    if (!nextIFDByteOffset) return
  }
  throw Error('Too many GeoTIFF overviews. Export a single image.')
}

function checkImage(image: GeoTIFFImage) {
  const w = image.getWidth(),
    h = image.getHeight()
  const tw = image.getTileWidth(),
    th = image.getTileHeight()
  const bands = image.getSamplesPerPixel()
  const directory = image.getFileDirectory()
  if (![w, h, tw, th].every(positiveInt) || w * h > LIMITS.cells || tw * th > LIMITS.cells)
    throw Error('Crop the orthophoto to at most 16 million source pixels.')
  // geotiff.js schedules a promise per block and sample. Guard narrow strips and malformed tile sizes.
  if (Math.ceil(w / tw) * Math.ceil(h / th) > 65_536)
    throw Error('Too many TIFF blocks. Re-export with larger tiles or strips.')
  if ((bands !== 3 && bands !== 4) || directory.PhotometricInterpretation !== 2)
    throw Error('Choose an 8-bit RGB or RGBA GeoTIFF.')
  for (let i = 0; i < bands; i++) {
    if (image.getBitsPerSample(i) !== 8 || image.getSampleFormat(i) !== 1)
      throw Error('Use unsigned 8-bit RGB channels for the orthophoto.')
  }
  const extra = directory.ExtraSamples?.[0]
  if (bands === 4 && extra !== 1 && extra !== 2)
    throw Error('The fourth band must be declared as alpha. Export RGB only if it contains infrared data.')
  return { bands, associated: bands === 4 && extra === 1 }
}

/** Decode the affine origin directly. A tie point need not be at pixel (0, 0). */
function placement(image: GeoTIFFImage, cloud: Cloud) {
  const keys = image.getGeoKeys() ?? {}
  if (
    keys.ProjectedCSTypeGeoKey !== cloud.crs ||
    (keys.GTModelTypeGeoKey ?? 1) !== 1 ||
    (keys.ProjLinearUnitsGeoKey ?? 9001) !== 9001
  )
    throw Error('Use a GeoTIFF in metres with embedded EPSG:' + cloud.crs + ' matching the survey.')
  const { ModelTransformation: m, ModelTiepoint: tie, ModelPixelScale: scale, Orientation } = image.getFileDirectory()
  if ((Orientation ?? 1) !== 1 || ![1, 2].includes(keys.GTRasterTypeGeoKey ?? 1))
    throw Error('Use a north-up GeoTIFF with rows starting at the top left.')
  let west: number, north: number, stepX: number, stepY: number
  if (m) {
    if (m.length !== 16 || tie || scale || m[15] !== 1 || [1, 2, 4, 6, 12, 13, 14].some((i) => m[i] !== 0))
      throw Error('Resample rotated, skewed or ambiguous imagery to a north-up grid.')
    stepX = m[0]
    stepY = -m[5]
    west = m[3]
    north = m[7]
  } else {
    if (tie?.length !== 6 || !scale) throw Error('A single GeoTIFF tie point and pixel scale are required.')
    stepX = scale[0]
    stepY = scale[1]
    west = tie[3] - tie[0] * stepX
    north = tie[4] + tie[1] * stepY
  }
  if (keys.GTRasterTypeGeoKey === 2) {
    west -= stepX / 2
    north += stepY / 2
  }
  const [x, y] = cloud.origin
  // A detailed Nazko tile retains the full survey origin. As in useScene, IDs run from
  // west to east and then south to north. Keep this separate from north-first TIFF rows.
  const detail = cloud.detailTile
  if (detail !== undefined && (!positiveInt(detail) || detail > 25)) throw Error('Invalid detail tile.')
  const size = detail ? TILE_SIZE_M : cloud.size
  const leftEdge = detail ? ((detail - 1) % 5) * TILE_SIZE_M : 0
  const bottomEdge = detail ? Math.floor((detail - 1) / 5) * TILE_SIZE_M : 0
  const topEdge = bottomEdge + size
  const accuracy = 8 * Number.EPSILON * Math.max(1, Math.abs(x), Math.abs(y), Math.abs(west), Math.abs(north), size)
  if (
    ![x, y, size, west, north, stepX, stepY].every(Number.isFinite) ||
    size <= 0 ||
    stepX <= accuracy ||
    stepY <= accuracy ||
    !Number.isFinite(stepX * image.getWidth() + stepY * image.getHeight())
  )
    throw Error('Expected finite, north-up GeoTIFF coordinates and positive pixel sizes.')
  // Keep native pixels intersecting the display frame. Only cancel floating-point noise from
  // subtracting large projected coordinates. Never round genuinely fractional cell offsets.
  const edge = (distance: number, step: number) => {
    const cells = distance / step
    const nearest = Math.round(cells)
    return Math.abs(distance - nearest * step) <= accuracy ? nearest : cells
  }
  west -= x
  north -= y
  const left = Math.max(0, Math.floor(edge(leftEdge - west, stepX)))
  const right = Math.min(image.getWidth(), Math.ceil(edge(leftEdge + size - west, stepX)))
  const top = Math.max(0, Math.floor(edge(north - topEdge, stepY)))
  const bottom = Math.min(image.getHeight(), Math.ceil(edge(north - bottomEdge, stepY)))
  const width = right - left,
    height = bottom - top
  if (width <= 0 || height <= 0) throw Error('No orthophoto pixels overlap the survey frame.')
  if (width * height > MAX_PIXELS) throw Error('Crop the survey overlap to at most 4,194,304 pixels.')
  const clean = (n: number, boundary: number) => (Math.abs(n - boundary) <= accuracy ? boundary : n)
  return {
    window: [left, top, right, bottom],
    width,
    height,
    stepX,
    stepY,
    west: clean(west + left * stepX, leftEdge),
    north: clean(north - top * stepY, topEdge),
  }
}

/** Local display only. Read the overlapping native window with no reprojection or elevation sampling. */
export async function readOrthophoto(
  file: File,
  cloud: Cloud,
  captureDate: string | null,
  signal?: AbortSignal,
): Promise<Orthophoto> {
  checkAborted(signal)
  if (!supportsOrthophoto(cloud)) throw Error('An orthophoto needs a survey with a known projected CRS in metres.')
  if (captureDate !== null && !validCaptureDate(captureDate))
    throw Error('Enter a valid capture date through today or leave the date blank.')
  if (!positiveInt(file.size) || file.size > MAX_BYTES) throw Error('Choose a non-empty GeoTIFF up to 64 MB.')
  const { fromArrayBuffer } = await openGeoTiffModule()
  checkAborted(signal)
  const bytes = await file.arrayBuffer()
  checkAborted(signal)
  if (bytes.byteLength !== file.size) throw Error('Could not read the complete GeoTIFF.')
  const tif = await fromArrayBuffer(bytes, signal)
  const image = await tif.getImage()
  checkAborted(signal)
  const { bands, associated } = checkImage(image)
  const { window, ...grid } = placement(image, cloud)
  await checkDirectories(tif, signal)
  checkAborted(signal)
  const pixels = await image.readRasters({ window, interleave: true, signal })
  checkAborted(signal)
  const count = grid.width * grid.height
  if (!(pixels instanceof Uint8Array) || pixels.length !== count * bands) throw Error('Incomplete RGB pixel data.')
  const noData = image.getGDALNoData()
  const rgba = new Uint8ClampedArray(count * 4)
  let visible = false
  for (let i = 0; i < count; i++) {
    const j = i * bands,
      k = i * 4
    const alpha = bands === 4 ? pixels[j + 3] : 255
    if (!alpha || (pixels[j] === noData && pixels[j + 1] === noData && pixels[j + 2] === noData)) continue
    const multiplier = associated ? 255 / alpha : 1
    for (let band = 0; band < 3; band++) rgba[k + band] = pixels[j + band] * multiplier
    rgba[k + 3] = alpha
    visible = true
  }
  if (!visible) throw Error('The overlapping image contains only transparent or NoData pixels.')
  return { ...grid, rgba, date: captureDate }
}

/** Integrate exact source-pixel overlap in integer subpixel units. Average premultiplied
 * colour, then restore straight RGBA. This leaves the original footprint intact for odd dimensions. */
export function orthophotoPreview(photo: Orthophoto, maxAxis = 320): Orthophoto {
  const { width: w, height: h, rgba: src } = photo
  if (!positiveInt(maxAxis) || !positiveInt(w) || !positiveInt(h) || w * h > MAX_PIXELS || src.length !== 4 * w * h)
    throw Error('Invalid orthophoto preview dimensions.')
  const longest = Math.max(w, h)
  if (longest <= maxAxis) return photo
  const width = Math.max(1, Math.round((w * maxAxis) / longest))
  const height = Math.max(1, Math.round((h * maxAxis) / longest))
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    const top = y * h,
      bottom = top + h
    for (let x = 0; x < width; x++) {
      const left = x * w,
        right = left + w
      let a = 0,
        r = 0,
        g = 0,
        b = 0
      for (let v = Math.floor(top / height); v < Math.ceil(bottom / height); v++) {
        const dy = Math.min(bottom, (v + 1) * height) - Math.max(top, v * height)
        for (let u = Math.floor(left / width); u < Math.ceil(right / width); u++) {
          const dx = Math.min(right, (u + 1) * width) - Math.max(left, u * width)
          const k = 4 * (v * w + u)
          const weight = dx * dy * src[k + 3]
          a += weight
          r += weight * src[k]
          g += weight * src[k + 1]
          b += weight * src[k + 2]
        }
      }
      const index = 4 * (y * width + x)
      const alpha = Math.round(a / (w * h))
      if (alpha) {
        rgba[index] = Math.round(r / a)
        rgba[index + 1] = Math.round(g / a)
        rgba[index + 2] = Math.round(b / a)
        rgba[index + 3] = alpha
      }
    }
  }
  return { ...photo, width, height, stepX: (photo.stepX * w) / width, stepY: (photo.stepY * h) / height, rgba }
}
