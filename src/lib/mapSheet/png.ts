/**
 * A small PNG encoder over the platform's `CompressionStream`, so classed rasters reach the PDF
 * compressed (jsPDF writes raw RGBA uncompressed: about 9 MB for one tabloid frame at 150 dpi).
 * Opaque images are written as RGB, so the PDF needs no soft mask for them. No DOM access.
 */
import type { DrawOp, RasterImage } from './drawOps'
import { toBase64, crc32 } from '@/lib/bytes'

function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** Set a canvas PNG's print size without decoding or copying its compressed pixels. Browsers may supply 96 dpi. */
export async function withPngResolution(png: Blob, dpi: number): Promise<Blob> {
  const density = new Uint8Array(9)
  const view = new DataView(density.buffer)
  const perMetre = Math.round(dpi / 0.0254)
  view.setUint32(0, perMetre)
  view.setUint32(4, perMetre)
  density[8] = 1 // The two counts are pixels per metre.
  // pHYs, if present, always precedes IDAT. Insert just before IDAT when absent.
  let at = 8
  while (at + 12 <= png.size) {
    const header = new DataView(await png.slice(at, at + 8).arrayBuffer())
    const after = at + 12 + header.getUint32(0)
    const type = String.fromCharCode(...new Uint8Array(header.buffer, 4))
    if (type === 'pHYs' || type === 'IDAT') {
      return new Blob([png.slice(0, at), chunk('pHYs', density), png.slice(type === 'pHYs' ? after : at)], {
        type: 'image/png',
      })
    }
    at = after
  }
  throw Error('The browser did not produce a PNG image.')
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** PNG bytes for straight RGBA pixels. Each row uses the Sub filter. */
export async function encodePng(rgba: Uint8ClampedArray, width: number, height: number): Promise<Uint8Array> {
  if (rgba.length !== width * height * 4) throw Error('The image size does not match its pixels.')
  let opaque = true
  for (let i = 3; i < rgba.length; i += 4)
    if (rgba[i] !== 255) {
      opaque = false
      break
    }
  const channels = opaque ? 3 : 4
  const stride = width * channels
  const raw = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1)
    raw[row] = 1
    for (let x = 0; x < width; x++)
      for (let c = 0; c < channels; c++) {
        const value = rgba[(y * width + x) * 4 + c]
        const left = x > 0 ? rgba[(y * width + x - 1) * 4 + c] : 0
        raw[row + 1 + x * channels + c] = (value - left) & 0xff
      }
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header[8] = 8
  header[9] = opaque ? 2 : 6
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', await deflate(raw)),
    chunk('IEND', new Uint8Array()),
  ]
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/** An RGBA image as a PNG data URL; encoded images pass through. */
export async function encodedImage(image: RasterImage): Promise<RasterImage> {
  if (image.kind !== 'rgba') return image
  const png = await encodePng(image.data, image.width, image.height)
  return {
    kind: 'url',
    url: `data:image/png;base64,${toBase64(png)}`,
    format: 'PNG',
    width: image.width,
    height: image.height,
  }
}

/** The same operations with every raw raster encoded as PNG, ready for the PDF and the preview. */
export async function encodeSheetImages(ops: readonly DrawOp[]): Promise<DrawOp[]> {
  return Promise.all(ops.map(async (op) => (op.op === 'image' ? { ...op, image: await encodedImage(op.image) } : op)))
}
