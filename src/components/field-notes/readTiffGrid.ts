import type { GeoTIFF, GeoTIFFImage } from 'geotiff'
import { SHEET_LIMITS } from '@/lib/fieldNotes/fieldSheets'
import { TIFF_LIMITS, type ElevationGrid } from '@/lib/fieldNotes/elevationGrid'
import { tiffGeometry } from '@/lib/fieldNotes/tiffGeometry'

function layout(image: GeoTIFFImage) {
  const bands = image.getSamplesPerPixel(),
    d = image.getFileDirectory()
  const bits = d.BitsPerSample?.[0],
    format = d.SampleFormat?.[0] ?? 1
  const grey = d.PhotometricInterpretation === 1 && bands === 1
  const rgb = d.PhotometricInterpretation === 2 && (bands === 3 || (bands === 4 && d.ExtraSamples?.[0] === 2))
  const numeric =
    grey && (((format === 1 || format === 2) && [16, 32].includes(bits)) || (format === 3 && [32, 64].includes(bits)))
  if (
    (!numeric && (!(grey || rgb) || bits !== 8 || format !== 1)) ||
    d.BitsPerSample.length !== bands ||
    Array.from(d.BitsPerSample).some((v) => v !== bits) ||
    (d.SampleFormat && Array.from(d.SampleFormat).some((v) => v !== format))
  )
    throw Error(
      'Choose an 8-bit greyscale, RGB or RGBA image, or a single 16/32-bit integer or floating-point elevation band.',
    )
  return { bands, numeric, bytes: (bands * bits) / 8 }
}

async function overview(file: GeoTIFF, base: GeoTIFFImage, width: number, height: number) {
  let best = base
  for (let i = 1; i < 16; i++) {
    if (!best || best.getWidth() < 1.9 * width || best.getHeight() < 1.9 * height) break
    let candidate
    try {
      candidate = await file.getImage(i)
    } catch {
      break
    }
    const tags = candidate.getFileDirectory()
    if (
      !(tags.NewSubfileType & 1) ||
      tags.NewSubfileType & 4 ||
      candidate.getSamplesPerPixel() !== base.getSamplesPerPixel() ||
      candidate.getWidth() < width ||
      candidate.getHeight() < height ||
      candidate.getWidth() >= best.getWidth() ||
      Math.abs((candidate.getHeight() * base.getWidth()) / base.getHeight() - candidate.getWidth()) > 2
    )
      continue
    if (!layout(candidate).numeric) best = candidate
  }
  return best
}

function units(value: unknown, vertical: number, unit: number) {
  const text = String(value ?? '').trim()
  if (/^(m|metres?|meters?)$/i.test(text)) return 'm'
  if (text) return /^[a-zA-Z0-9 ._/-]{1,24}$/.test(text) ? text : ''
  if (unit === 9002) return 'ft'
  if (unit === 9003) return 'US survey ft'
  return unit === 9001 || vertical === 6647 ? 'm' : ''
}

// Read whole native tiles or strips in bounded groups. Asking geotiff.js for a
// smaller output alone would still allocate the entire input window first.
export async function readTiffGrid(file: GeoTIFF, signal: AbortSignal, progress?: (percent: number) => void) {
  const base = await file.getImage(),
    tags = base.getFileDirectory(),
    keys = base.getGeoKeys()
  const w = base.getWidth(),
    h = base.getHeight()
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    Math.min(w, h) < 128 ||
    Math.max(w, h) > TIFF_LIMITS.side ||
    w * h > TIFF_LIMITS.pixels
  )
    throw Error('Choose 128–65,536 pixels per side, up to 268 megapixels. Crop larger maps first.')
  if (
    (tags.Orientation ?? 1) !== 1 ||
    tags.ModelTransformation ||
    tags.ModelTiepoint?.length !== 6 ||
    tags.ModelTiepoint[0] !== 0 ||
    tags.ModelTiepoint[1] !== 0 ||
    !tags.ModelPixelScale
  )
    throw Error('Use a north-up GeoTIFF with one tie point at the top left.')
  const epsg = Number(keys?.ProjectedCSTypeGeoKey ?? keys?.GeographicTypeGeoKey)
  const [dx, dy] = base.getResolution(),
    [x, y] = base.getOrigin()
  if (!(dx > 0 && dy < 0) || ![x, y, dx, dy].every(Number.isFinite)) throw Error('Use a north-up GeoTIFF.')
  const offset = keys?.GTRasterTypeGeoKey === 2 ? 0.5 : 0
  const west = x - dx * offset,
    north = y - dy * offset,
    spanX = dx * w,
    spanY = -dy * h
  const { numeric, bands, bytes } = layout(base)
  const ratio = Math.min(
    1,
    SHEET_LIMITS.side / Math.max(w, h),
    Math.sqrt((numeric ? TIFF_LIMITS.samples : SHEET_LIMITS.pixels) / (w * h)),
  )
  const width = Math.floor(w * ratio),
    height = Math.floor(h * ratio)
  if (Math.min(width, height) < 128) throw Error('Crop this narrow map to a less elongated area.')
  const geometry = tiffGeometry({ epsg, west, north, spanX, spanY }, width, height)
  signal.throwIfAborted()
  const image = numeric ? base : await overview(file, base, width, height)
  const iw = image.getWidth(),
    ih = image.getHeight(),
    tw = image.getTileWidth(),
    th = image.getTileHeight()
  if (!Number.isInteger(tw) || !Number.isInteger(th) || tw < 1 || th < 1 || tw * th * bytes > TIFF_LIMITS.blockBytes)
    throw Error('Retile this raster with blocks up to 16 MiB decoded.')
  const bw = Math.min(iw, tw * Math.max(1, Math.min(32, Math.floor(3145728 / (tw * th * bytes)))))
  const bh = th * Math.max(1, Math.min(64, Math.floor(3145728 / (bw * bytes * th))))
  const meta = numeric ? base.getGDALMetadata(0) : null
  const scale = Number(meta?.SCALE ?? 1),
    bias = Number(meta?.OFFSET ?? 0)
  if (!Number.isFinite(scale) || !Number.isFinite(bias)) throw Error('Invalid elevation scale or offset.')
  const nodata = base.getGDALNoData()
  const missing = nodata !== null && tags.SampleFormat?.[0] === 3 && bytes === 4 ? Math.fround(nodata) : nodata
  const cells = numeric ? new Float32Array(width * height) : undefined
  const pixels = numeric ? undefined : new Uint8Array(width * height * 4)
  let min = Infinity,
    max = -Infinity,
    empty = 0,
    last = -5
  for (let top = 0; top < ih; top += bh)
    for (let left = 0; left < iw; left += bw) {
      signal.throwIfAborted()
      const right = Math.min(left + bw, iw),
        bottom = Math.min(top + bh, ih)
      const firstX = Math.ceil((left * width) / iw - 0.5),
        endX = Math.ceil((right * width) / iw - 0.5)
      const firstY = Math.ceil((top * height) / ih - 0.5),
        endY = Math.ceil((bottom * height) / ih - 0.5)
      if (firstX >= endX || firstY >= endY) continue
      const values = await image.readRasters({ window: [left, top, right, bottom], interleave: true, signal })
      if (!ArrayBuffer.isView(values) || values.length !== (right - left) * (bottom - top) * bands)
        throw Error('Incomplete GeoTIFF block.')
      for (let row = firstY; row < endY; row++) {
        const from = (Math.floor(((row + 0.5) * ih) / height) - top) * (right - left) - left
        for (let col = firstX; col < endX; col++) {
          const k = (from + Math.floor(((col + 0.5) * iw) / width)) * bands,
            i = row * width + col
          const a = values[k]
          if (cells) {
            const v = a === missing ? NaN : Math.fround(a * scale + bias)
            if (!Number.isFinite(v)) {
              cells[i] = NaN
              empty++
              continue
            }
            cells[i] = v
            if (v < min) min = v
            if (v > max) max = v
          } else if (pixels) {
            const b = bands === 1 ? a : values[k + 1],
              c = bands === 1 ? a : values[k + 2]
            const alpha = a === missing && b === missing && c === missing ? 0 : bands === 4 ? values[k + 3] : 255
            if (!alpha) empty++
            pixels[i * 4] = a
            pixels[i * 4 + 1] = b
            pixels[i * 4 + 2] = c
            pixels[i * 4 + 3] = alpha
          }
        }
      }
      const pct = Math.floor((100 * (top + ((bottom - top) * right) / iw)) / ih)
      if (pct - last >= 5) {
        progress?.(pct)
        last = pct
      }
    }
  if (empty === width * height) throw Error('This raster contains no usable pixels.')
  const grid: ElevationGrid | undefined = cells
    ? {
        width,
        height,
        epsg,
        west,
        north,
        dx: spanX / width,
        dy: spanY / height,
        unit: units(meta?.UNITTYPE, keys.VerticalCSTypeGeoKey, keys.VerticalUnitsGeoKey),
        min,
        max,
        missing: empty,
        reduced: ratio < 1,
      }
    : undefined
  return { width, height, epsg, pixels, cells, geometry, grid }
}
