import { encode } from 'fast-png'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import { toBase64 as base64 } from '@/lib/bytes'
import type { Bounds } from '../projection'

export interface Relief {
  epsg: number
  name: string
  bounds: Bounds
  url: string
  tif: Uint8Array
}
export async function readRelief(buffer: ArrayBuffer, name: string): Promise<Relief> {
  if (buffer.byteLength > 64 * 1024 * 1024) throw Error('Use a hillshade GeoTIFF no larger than 64 MB.')
  const { fromArrayBuffer } = await openGeoTiffModule()
  const tiff = await fromArrayBuffer(buffer)
  const image = await tiff.getImage()
  const keys = image.getGeoKeys()
  const epsg = Number(keys?.ProjectedCSTypeGeoKey)
  const dir = image.getFileDirectory()
  const [dx, dy] = image.getResolution()
  const w = image.getWidth(),
    h = image.getHeight()
  const [x, y] = image.getOrigin()
  if (
    !Number.isInteger(epsg) ||
    keys?.GTRasterTypeGeoKey === 2 ||
    dir.ModelTransformation ||
    dx <= 0 ||
    dy >= 0 ||
    ![x, y, dx, dy].every(Number.isFinite)
  )
    throw Error('Choose a projected, north-up, pixel-area hillshade with an EPSG code.')
  if (
    !w ||
    !h ||
    w * h > 20_000_000 ||
    image.getSamplesPerPixel() !== 1 ||
    dir.BitsPerSample[0] !== 8 ||
    dir.PhotometricInterpretation !== 1
  )
    throw Error('Choose an 8-bit grayscale hillshade with up to 20 million pixels.')
  const ratio = Math.min(1, 2450 / Math.max(w, h))
  const width = Math.max(1, Math.round(w * ratio)),
    height = Math.max(1, Math.round(h * ratio))
  const pixels = await image.readRasters({ width, height, interleave: true })
  if (!(pixels instanceof Uint8Array)) throw Error('Choose unsigned 8-bit hillshade values.')
  const missing = image.getGDALNoData()
  if (missing !== null)
    pixels.forEach((v, i) => {
      if (v === missing) pixels[i] = 255
    })
  const bytes = encode({ width, height, data: pixels, channels: 1 })
  return {
    epsg,
    name,
    bounds: [x, y + h * dy, x + w * dx, y],
    url: 'data:image/png;base64,' + base64(bytes),
    tif: new Uint8Array(buffer),
  }
}
