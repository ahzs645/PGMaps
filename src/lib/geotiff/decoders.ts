/**
 * The TIFF decoders PGMaps adds to geotiff.js, so every GeoTIFF a person brings in reads the way
 * GDAL reads it:
 *
 * - ZSTD (50000), which geotiff.js leaves unregistered, for any cell type and predictor;
 * - LERC (34887) with its mask: geotiff.js's own LERC decoder drops the mask and reads every masked
 *   cell as 0, a height of zero metres; here a masked cell reads as the file's no-data value, or NaN
 *   for a float band without one, as GDAL fills it;
 * - LZMA (34925) as libtiff writes it, a delta filter ahead of LZMA2 (`xzTiff.ts`, through
 *   xz-decompress);
 * - JPEG XL (50002, 52546), which no decoder here reads, as a plain refusal that says how to save the
 *   file again, in place of "Unknown compression method".
 *
 * geotiff.js's registry is one per JavaScript realm (the page, each worker): call
 * `registerGeoTiffDecoders` once in each, before reading. `openGeoTiffModule` (`geotiffModule.ts`)
 * does it for the page. No DOM and no network: the decoders' libraries are loaded on first use.
 */

import { decodeTiffLzma } from './xzTiff'

interface Directory {
  BitsPerSample?: ArrayLike<number>
  SampleFormat?: ArrayLike<number>
  SamplesPerPixel?: number
  PlanarConfiguration?: number
  TileWidth?: number
  TileLength?: number
  ImageWidth?: number
  ImageLength?: number
  RowsPerStrip?: number
  LercParameters?: ArrayLike<number>
  GDAL_NODATA?: string
}

/** What geotiff.js exports that this needs, passed in so the module stays free of a static import. */
export interface GeoTiffRegistry {
  addDecoder: (codes: number | number[], load: () => Promise<unknown> | unknown) => void
  BaseDecoder: new () => object
}

/** The compression codes this file reads, beyond geotiff.js's own. */
export const ADDED_TIFF_CODECS = { zstd: 50000, lerc: 34887, lzma: 34925 } as const
export const REFUSED_TIFF_CODECS: Record<number, string> = {
  50002: 'JPEG XL',
  52546: 'JPEG XL',
}

export class UnreadableCompression extends Error {
  constructor(name: string) {
    super(
      `This GeoTIFF is compressed with ${name}, which PGMaps cannot read in the browser. Save it again as DEFLATE, LZW or LERC (in QGIS: Export → Save As…; with GDAL: gdal_translate -co COMPRESS=DEFLATE).`,
    )
    this.name = 'UnreadableCompression'
  }
}

/** The cells of one block or strip: width, height and samples, as geotiff.js decodes them. */
function blockShape(d: Directory) {
  const width = Number(d.TileWidth ?? d.ImageWidth ?? 0)
  const height = Number(d.TileLength ?? d.RowsPerStrip ?? d.ImageLength ?? 0)
  const samples = d.PlanarConfiguration === 2 ? 1 : Number(d.SamplesPerPixel ?? 1)
  const bytes = Number(d.BitsPerSample?.[0] ?? 8) / 8
  return { width, height, samples, bytes }
}

/** The no-data value a masked cell reads as: the file's, else NaN for floats, else 0. */
export function maskFill(d: Directory): number {
  const isFloat = Number(d.SampleFormat?.[0] ?? 1) === 3
  const text = d.GDAL_NODATA?.replace(/\0/g, '').trim()
  if (text) {
    const v = Number(text.toLowerCase() === 'nan' ? NaN : text)
    if (!Number.isNaN(v) || isFloat) return v
  }
  return isFloat ? NaN : 0
}

let zstd: Promise<{ decode(bytes: Uint8Array, size?: number): Uint8Array }> | null = null
function zstdDecoder() {
  zstd ??= import('zstddec').then(async ({ ZSTDDecoder }) => {
    const decoder = new ZSTDDecoder()
    await decoder.init()
    return decoder
  })
  return zstd
}

type LercDecode = (
  buffer: ArrayBuffer,
  options?: { returnPixelInterleavedDims?: boolean },
) => { pixels: ArrayLike<number>[]; mask?: Uint8Array | null; width: number; height: number }

let lerc: Promise<LercDecode> | null = null
function lercDecoder() {
  lerc ??= import('lerc').then((m) => {
    const lib = ((m as { default?: unknown }).default ?? m) as { decode: LercDecode }
    return lib.decode.bind(lib)
  })
  return lerc
}

type XzStream = new (compressed: ReadableStream<Uint8Array>) => ReadableStream<Uint8Array>

let xz: Promise<XzStream> | null = null
function xzStream() {
  xz ??= import('xz-decompress').then((m) => {
    const lib = m as { XzReadableStream?: XzStream; default?: { XzReadableStream: XzStream } }
    return (lib.XzReadableStream ?? lib.default!.XzReadableStream) as XzStream
  })
  return xz
}

async function decodeXz(stream: Uint8Array): Promise<Uint8Array> {
  const XzReadableStream = await xzStream()
  const reader = new XzReadableStream(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(stream)
        controller.close()
      },
    }),
  ).getReader()
  const parts: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    length += value.length
  }
  const out = new Uint8Array(length)
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

const registered = new WeakSet<object>()

export function registerGeoTiffDecoders({ addDecoder, BaseDecoder }: GeoTiffRegistry) {
  if (registered.has(addDecoder)) return
  registered.add(addDecoder)

  addDecoder(ADDED_TIFF_CODECS.zstd, async () => {
    const decoder = await zstdDecoder()
    return class ZstdDecoder extends BaseDecoder {
      size: number
      constructor(d: Directory) {
        super()
        const { width, height, samples, bytes } = blockShape(d)
        this.size = width * height * samples * bytes
      }
      decodeBlock(buffer: ArrayBuffer): ArrayBuffer {
        const out = decoder.decode(new Uint8Array(buffer), this.size || undefined)
        return out.slice().buffer
      }
    }
  })

  addDecoder(ADDED_TIFF_CODECS.lerc, async () => {
    const decode = await lercDecoder()
    const { unzlibSync, inflateSync } = await import('fflate')
    return class LercMaskedDecoder extends BaseDecoder {
      added: number
      interleaved: boolean
      fill: number
      constructor(d: Directory) {
        super()
        this.added = Number(d.LercParameters?.[1] ?? 0)
        this.interleaved = (d.PlanarConfiguration ?? 1) === 1
        this.fill = maskFill(d)
      }
      async decodeBlock(buffer: ArrayBuffer): Promise<ArrayBuffer> {
        let blob: Uint8Array = new Uint8Array(buffer)
        if (this.added === 1) blob = blob[0] === 0x78 ? unzlibSync(blob) : inflateSync(blob)
        else if (this.added === 2) blob = (await zstdDecoder()).decode(blob)
        else if (this.added !== 0) throw Error(`Unknown LERC added compression ${this.added}.`)
        const copy = blob.byteOffset === 0 && blob.byteLength === blob.buffer.byteLength ? blob : blob.slice()
        const result = decode(copy.buffer as ArrayBuffer, { returnPixelInterleavedDims: this.interleaved })
        const cells = result.pixels[0] as unknown as { length: number; [i: number]: number; buffer: ArrayBuffer }
        const mask = result.mask
        if (mask) {
          const per = cells.length / mask.length
          for (let i = 0; i < mask.length; i++)
            if (!mask[i]) for (let s = 0; s < per; s++) cells[i * per + s] = this.fill
        }
        return cells.buffer
      }
    }
  })

  addDecoder(ADDED_TIFF_CODECS.lzma, async () => {
    await xzStream()
    return class LzmaDecoder extends BaseDecoder {
      async decodeBlock(buffer: ArrayBuffer): Promise<ArrayBuffer> {
        const out = await decodeTiffLzma(new Uint8Array(buffer), decodeXz)
        return out.buffer.byteLength === out.length ? (out.buffer as ArrayBuffer) : out.slice().buffer
      }
    }
  })

  for (const [code, name] of Object.entries(REFUSED_TIFF_CODECS))
    addDecoder(Number(code), () => {
      throw new UnreadableCompression(name)
    })
}
