/**
 * Measures every GeoTIFF format PGMaps writes (`src/lib/geotiff/writeGeoTiff.ts`) on real rasters, with
 * the same encoders the browser runs, and writes `src/lib/geotiff/formatMeasurements.json`, which the
 * format picker's speed and storage marks read (`tiffFormats.ts`).
 *
 * Give it bare-earth/canopy-height GeoTIFFs (two float bands, BEM then CHM, as FAIB publishes them):
 *
 *     npx tsx scripts/geotiff/measure-formats.ts <bem_chm.tif> [<bem_chm.tif> …]
 *
 * Four kinds of raster are measured: the bare earth (elevation), the canopy height (height), canopy
 * height classes made from it (classes, 8-bit), and slope in degrees made from the bare earth (values).
 * Sizes are summed over the files; times are the fastest of three runs. The source files are not kept.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { compress as zstdCompress, init as zstdInit } from '@bokuweb/zstd-wasm'
import * as geotiff from 'geotiff'
import { registerGeoTiffDecoders, type GeoTiffRegistry } from '../../src/lib/geotiff/decoders'
import { RASTER_FORMATS, RASTER_KINDS, formatFor, type RasterKind } from '../../src/lib/geotiff/tiffFormats'
import { writeGeoTiff, type GeoTiffBand, type TiffCodecs } from '../../src/lib/geotiff/writeGeoTiff'

registerGeoTiffDecoders(geotiff as unknown as GeoTiffRegistry)
const CLASS_BREAKS = [2, 5, 10, 15, 20, 25, 30, 40]

async function bands(path: string) {
  const bytes = readFileSync(path)
  const image = await (
    await geotiff.fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  ).getImage()
  const [bem, chm] = (await image.readRasters()) as unknown as Float32Array[]
  const width = image.getWidth()
  const height = image.getHeight()
  const classes = new Uint8Array(chm.length).fill(255)
  const slope = new Float32Array(bem.length).fill(NaN)
  for (let i = 0; i < chm.length; i++)
    if (!Number.isNaN(chm[i])) classes[i] = CLASS_BREAKS.filter((b) => chm[i] >= b).length
  for (let r = 1; r < height - 1; r++)
    for (let c = 1; c < width - 1; c++) {
      const i = r * width + c
      const dx = (bem[i + 1] - bem[i - 1]) / 2
      const dy = (bem[i + width] - bem[i - width]) / 2
      slope[i] = (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI
    }
  const place = { width, height, west: 0, north: 0, cellX: 1, cellY: 1, epsg: 3005 }
  const out: Record<RasterKind, GeoTiffBand> = {
    elevation: { ...place, values: bem, nodata: NaN },
    height: { ...place, values: chm, nodata: NaN },
    classes: { ...place, values: classes, nodata: 255 },
    values: { ...place, values: slope, nodata: NaN },
  }
  return out
}

async function main() {
  const files = process.argv.slice(2)
  if (!files.length) throw Error('Give one or more BEM/CHM GeoTIFFs.')
  const sets = await Promise.all(files.map(bands))
  // The Node build of the browser's ZSTD encoder (`src/lib/geotiffCodecs.ts` loads the web build).
  await zstdInit()
  const codecs: TiffCodecs = { zstd: (bytes, level) => zstdCompress(bytes, level) }
  const results: Record<
    string,
    Record<string, { bytes: number; writeMs: number; readMs: number; maxError: number }>
  > = {}
  const raw: Record<string, number> = {}
  const cells: Record<string, number> = {}
  for (const kind of Object.keys(RASTER_KINDS) as RasterKind[]) {
    results[kind] = {}
    raw[kind] = sets.reduce((s, b) => s + b[kind].values.byteLength, 0)
    cells[kind] = sets.reduce((s, b) => s + b[kind].width * b[kind].height, 0)
    for (const id of RASTER_KINDS[kind].formats) {
      const format = formatFor(kind, id)
      let bytes = 0,
        writeMs = 0,
        readMs = 0,
        maxError = 0
      for (const set of sets) {
        const band = set[kind]
        let best = Infinity,
          bestRead = Infinity,
          file = new Uint8Array(0)
        for (let run = 0; run < 3; run++) {
          const t = performance.now()
          file = writeGeoTiff(band, format, undefined, codecs)
          best = Math.min(best, performance.now() - t)
        }
        let back: ArrayLike<number> = []
        for (let run = 0; run < 3; run++) {
          const t = performance.now()
          const image = await (await geotiff.fromArrayBuffer(file.slice().buffer)).getImage()
          back = ((await image.readRasters()) as unknown as ArrayLike<number>[])[0]
          bestRead = Math.min(bestRead, performance.now() - t)
        }
        for (let i = 0; i < band.values.length; i++) {
          const v = band.values[i]
          if (Number.isNaN(v)) continue
          maxError = Math.max(maxError, Math.abs(back[i] - v))
        }
        bytes += file.length
        writeMs += best
        readMs += bestRead
      }
      results[kind][id] = {
        bytes,
        writeMs: Math.round(writeMs),
        readMs: Math.round(readMs),
        maxError: Number(maxError.toPrecision(3)),
      }
      console.log(kind, id, bytes, (bytes / raw[kind]).toFixed(3), Math.round(writeMs), Math.round(readMs), maxError)
    }
  }
  const measured = {
    note: 'Written by scripts/geotiff/measure-formats.ts with the encoders the browser runs; sizes summed, times the fastest of three runs, in Node.',
    source: `${files.length} LidarBC 1 m bare earth and canopy height tiles from FAIB (${sets.reduce((s, b) => s + b.elevation.width * b.elevation.height, 0).toLocaleString('en-CA')} cells each kind)`,
    measuredOn: new Date().toISOString().slice(0, 10),
    formats: Object.keys(RASTER_FORMATS),
    uncompressedBytes: raw,
    cells,
    results,
  }
  writeFileSync('src/lib/geotiff/formatMeasurements.json', JSON.stringify(measured, null, 2) + '\n')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
