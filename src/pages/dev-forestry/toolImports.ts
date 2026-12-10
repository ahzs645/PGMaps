/** Browser adapters; no requests or uploads. Original assets stay on the user's device. */
import { createId } from './scene'
import { showablePhoto } from '@/lib/heic/heicDecodeClient'
import { MAX_RASTER_CELLS, parseRasters, rasterProjection } from '@/lib/forestry/terrain/localRaster'
import type { LocalRaster } from './types'
import type { FieldRecord } from './assessmentTools'
import { takenAtUtc as photoTakenAtFromTags } from './photoFlight'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'

export async function importFieldImage(
  file: File,
  kind: FieldRecord['kind'],
  viewId: string | null,
): Promise<FieldRecord> {
  if (file.size > 25_000_000) throw new Error('Use an image smaller than 25 MB.')
  let meta: Record<string, unknown> = {}
  try {
    const exifr = await import('exifr')
    meta = (await exifr.parse(file)) ?? {}
  } catch {
    /* Missing EXIF remains unknown; fields can be recorded by the reviewer. */
  }
  // A HEIC photo is decoded here where the browser cannot show it; its tags came from the file itself, above.
  const shown = await showablePhoto(file)
  const { dataUrl, width, height } = await fieldImageFromBlob(shown.blob)
  const num = (key: string) =>
    typeof meta[key] === 'number' && Number.isFinite(meta[key]) ? (meta[key] as number) : null
  const date =
    meta.DateTimeOriginal instanceof Date && Number.isFinite(meta.DateTimeOriginal.getTime())
      ? `${meta.DateTimeOriginal.getFullYear()}-${String(meta.DateTimeOriginal.getMonth() + 1).padStart(2, '0')}-${String(meta.DateTimeOriginal.getDate()).padStart(2, '0')}`
      : ''
  const focal35 = num('FocalLengthIn35mmFormat') ?? num('FocalLengthIn35mmFilm')
  // The GPS fix's time, else the zoned or bare camera clock, as the own-photo window reads it.
  const takenAtUtc = kind === 'photo' ? (photoTakenAtFromTags(meta)?.iso ?? null) : null
  return {
    id: createId('field'),
    name: file.name.slice(0, 200),
    viewId,
    kind,
    image: dataUrl,
    width,
    height,
    captured: date,
    notes: '',
    lng: num('longitude'),
    lat: num('latitude'),
    altitude:
      num('GPSAltitude') === null
        ? null
        : meta.GPSAltitudeRef === 1
          ? -Math.abs(num('GPSAltitude')!)
          : num('GPSAltitude'),
    verticalReference: '',
    bearing: ['T', 'True North'].includes(String(meta.GPSImgDirectionRef)) ? num('GPSImgDirection') : null,
    pitch: 0,
    roll: 0,
    hfov:
      focal35 && focal35 > 0
        ? (2 * Math.atan((Math.hypot(36, 24) * width) / Math.hypot(width, height) / (2 * focal35)) * 180) / Math.PI
        : null,
    focalMm: num('FocalLength'),
    focal35Mm: focal35,
    originalName: file.name,
    alignmentChecked: false,
    annotations: [],
    ...(takenAtUtc ? { takenAtUtc } : {}),
  }
}

/** The longest side of a field record's image, pixels: the record shows the photo; its original keeps the detail. */
const FIELD_IMAGE_MAX_PX = 1600
/** The longest side of a photo's thumbnail in a strip: a strip of full-size photos decodes every one of them whole. */
const FIELD_THUMB_MAX_PX = 320

/** A canvas as a JPEG data URL, encoded off the page's thread (`toDataURL` holds it for the whole encode). */
async function jpegDataUrl(canvas: HTMLCanvasElement, quality: number): Promise<string> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!blob) throw new Error('This browser could not write the photo as JPEG.')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  // In runs: one call with every byte as an argument overflows the stack on a large picture.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:image/jpeg;base64,${btoa(binary)}`
}

/**
 * A photo the browser can show (a JPEG or PNG, or a HEIC already decoded by `showablePhoto`) re-encoded as a field
 * record's image: a JPEG at most `FIELD_IMAGE_MAX_PX` on its longer side, on white. `thumb` is the same picture at
 * most `FIELD_THUMB_MAX_PX` on its longer side, for a strip of photos; both come from the one decode.
 */
export async function fieldImageFromBlob(
  blob: Blob,
): Promise<{ dataUrl: string; width: number; height: number; thumb: string }> {
  const bitmap = await createImageBitmap(blob)
  try {
    const drawn = (maxPx: number) => {
      const factor = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height)),
        canvas = document.createElement('canvas')
      canvas.width = Math.round(bitmap.width * factor)
      canvas.height = Math.round(bitmap.height * factor)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Image decoding is unavailable.')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      return canvas
    }
    const full = drawn(FIELD_IMAGE_MAX_PX)
    const { width, height } = full
    const [dataUrl, thumb] = await Promise.all([jpegDataUrl(full, 0.82), jpegDataUrl(drawn(FIELD_THUMB_MAX_PX), 0.8)])
    return { dataUrl, width, height, thumb }
  } finally {
    bitmap.close()
  }
}

export async function importLocalRaster(
  file: File,
  kind: LocalRaster['kind'],
  acquired: string,
  verticalReference: string,
): Promise<LocalRaster> {
  if (!verticalReference.trim())
    throw new Error('Record the terrain vertical datum, or confirm canopy heights are metres above ground.')
  if (file.size > 64_000_000) throw new Error('Crop the raster to the assessment area; the file limit is 64 MB.')
  const data = await file.arrayBuffer(),
    { fromArrayBuffer } = await openGeoTiffModule(),
    tiff = await fromArrayBuffer(data),
    image = await tiff.getImage()
  const width = image.getWidth(),
    height = image.getHeight()
  if (width * height > MAX_RASTER_CELLS)
    throw new Error(
      'Crop the GeoTIFF to at most 1,048,576 native cells (for example 1024 × 1024). No automatic resolution reduction is applied.',
    )
  if (image.getSamplesPerPixel() !== 1) throw new Error('Use a single-band terrain elevation or canopy-height GeoTIFF.')
  if (image.fileDirectory.ModelTransformation)
    throw new Error('Reproject a rotated raster to a north-up GeoTIFF before importing.')
  const keys = image.getGeoKeys(),
    epsg = Number(keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey)
  rasterProjection(epsg)
  if (keys.VerticalUnitsGeoKey && keys.VerticalUnitsGeoKey !== 9001)
    throw new Error('Convert vertical values to metres before importing.')
  const origin = image.getOrigin(),
    size = image.getResolution(),
    pixelCentre = keys.GTRasterTypeGeoKey === 2 ? 0 : 0.5
  const rasters = await image.readRasters({ samples: [0], interleave: true }),
    noData = image.getGDALNoData()
  const values = Array.from(rasters as ArrayLike<number>, (v) => (!Number.isFinite(v) || v === noData ? null : v))
  const digest = await crypto.subtle.digest('SHA-256', data),
    sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  const raster: LocalRaster = {
    id: createId('raster'),
    name: file.name.slice(0, 200),
    kind,
    epsg,
    origin: [origin[0] + size[0] * pixelCentre, origin[1] + size[1] * pixelCentre],
    pixelSize: [size[0], size[1]],
    width,
    height,
    values,
    acquired,
    verticalReference: verticalReference.trim(),
    sha256,
  }
  return parseRasters([raster])[0]
}
