/**
 * A stac-airphoto-bc thumbnail (a single-band Cloud Optimized GeoTIFF in BC Albers, its picture already
 * turned and placed by fly) as pixels for a map image source. Zero is the catalogue's fill outside the
 * scan and is drawn clear. Browser-only (geotiff's range reads over `fetch`).
 */
import { fromUrl } from 'geotiff'

/** The longest side read, pixels: the smallest overview at least this large, or the full image. */
const MAX_SIDE = 1400

export async function readPlacedCog(url: string, signal?: AbortSignal): Promise<ImageData> {
  const tiff = await fromUrl(url, { allowFullFile: false })
  const count = await tiff.getImageCount()
  let image = await tiff.getImage(0)
  for (let i = count - 1; i > 0; i--) {
    const candidate = await tiff.getImage(i)
    if (Math.max(candidate.getWidth(), candidate.getHeight()) >= Math.min(MAX_SIDE, image.getWidth())) {
      image = candidate
      break
    }
  }
  const width = image.getWidth()
  const height = image.getHeight()
  const bands = image.getSamplesPerPixel()
  const raster = (await image.readRasters({ interleave: true, signal })) as unknown as ArrayLike<number>
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let p = 0; p < width * height; p++) {
    const r = raster[p * bands]
    const g = bands >= 3 ? raster[p * bands + 1] : r
    const b = bands >= 3 ? raster[p * bands + 2] : r
    rgba[p * 4] = r
    rgba[p * 4 + 1] = g
    rgba[p * 4 + 2] = b
    rgba[p * 4 + 3] = r === 0 && g === 0 && b === 0 ? 0 : 255
  }
  return new ImageData(rgba, width, height)
}
