/**
 * CCISS's GeoTIFFs as atoms (`docs/state-atoms.md`, **Services**): the person's own file, read
 * through the `LocalFiles` service, or the hosted one, read through `DataFiles` (then its fallback on
 * a 404), and the numeric cell under a point. Each is an atom keyed by what it reads, so choosing
 * another file or point leaves the last one's atom, whose read is interrupted and whose GeoTIFF is
 * closed when it is let go. Portable.
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { Atom, type AsyncResult } from 'effect/reactivity'
import { notAsked, requestAtoms } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles, dataFileStatus, GeoTiff, LocalFiles, type GeoTiffFile, type LocalFile } from '@/lib/state/services'
import { sampleCcissRaster, type GeoTIFFImage, type RasterSample } from '../raster'

/** An opened raster, or a hosted one this deploy does not publish (not an error). */
export type RasterOpened = { image: GeoTIFFImage; origin: 'hosted' | 'file' } | { missing: true }

/** The hosted file is not published here: a 404, or an answer that is not a TIFF (an HTML fallback page). */
class HostedTiffMissing extends Data.TaggedError('HostedTiffMissing')<{ readonly path: string }> {}

const isMissing = (error: unknown) => error instanceof HostedTiffMissing || dataFileStatus(error) === 404

const hostedTiffBytes = (path: string) =>
  Effect.gen(function* () {
    const files = yield* DataFiles
    const bytes = yield* Effect.tryPromise({ try: (signal) => files.bytes(path, signal), catch: (e) => e })
    const littleEndian = bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0
    const bigEndian = bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0 && bytes[3] === 0x2a
    if (bytes.length < 4 || !(littleEndian || bigEndian)) return yield* Effect.fail(new HostedTiffMissing({ path }))
    return bytes
  })

/** The GeoTIFF stays open while its atom lives, and is closed when the atom is let go. */
const opened = <E, R>(open: Effect.Effect<GeoTiffFile, E, R>) =>
  Effect.acquireRelease(open, (tiff) => Effect.promise(() => tiff.close()).pipe(Effect.ignore))

/** The person's own GeoTIFF, keyed by the file chosen. */
export const fileRasterAtom = requestAtoms((file: LocalFile) =>
  toolRuntime
    .atom(
      Effect.gen(function* () {
        const files = yield* LocalFiles
        const tiff = yield* opened(files.geoTiff(file))
        const image = yield* Effect.tryPromise({ try: () => tiff.getImage(), catch: (e) => e })
        return { image, origin: 'file' } as RasterOpened
      }),
    )
    .pipe(Atom.withLabel(`cciss:file-raster:${file.name ?? 'file'}`)),
)

/** The hosted GeoTIFF at `path` (then `fallback` when the first is missing), keyed by the two. */
export const hostedRasterAtom = Atom.family((key: string) => {
  const { path, fallback } = JSON.parse(key) as { path: string; fallback: string | null }
  return toolRuntime
    .atom(
      Effect.gen(function* () {
        const read = yield* Effect.result(hostedTiffBytes(path))
        let bytes: Uint8Array
        if (read._tag === 'Success') bytes = read.success
        else if (isMissing(read.failure) && fallback) {
          const second = yield* Effect.result(hostedTiffBytes(fallback))
          if (second._tag === 'Failure') {
            if (isMissing(second.failure)) return { missing: true } as RasterOpened
            return yield* Effect.fail(second.failure)
          }
          bytes = second.success
        } else if (isMissing(read.failure)) return { missing: true } as RasterOpened
        else return yield* Effect.fail(read.failure)
        const { fromArrayBuffer } = yield* (yield* GeoTiff).open
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
        const tiff = yield* opened(Effect.tryPromise({ try: () => fromArrayBuffer(buffer), catch: (e) => e }))
        const image = yield* Effect.tryPromise({ try: () => tiff.getImage(), catch: (e) => e })
        return { image, origin: 'hosted' } as RasterOpened
      }),
    )
    .pipe(Atom.withLabel(`cciss:hosted-raster:${key}`))
})

/** The key `hostedRasterAtom` takes. */
export const hostedRasterKey = (path: string, fallback?: string) => JSON.stringify({ path, fallback: fallback ?? null })

/** Nothing to open. */
export const noRasterAtom = notAsked<RasterOpened, unknown>('cciss:no-raster')

/** Nothing to sample. */
export const noSampleAtom = notAsked<RasterSample, unknown>('cciss:no-sample')

/** The cell under a point of an opened image, keyed by the image and then the point. */
const samples = new WeakMap<
  GeoTIFFImage,
  (point: string) => Atom.Atom<AsyncResult.AsyncResult<RasterSample, unknown>>
>()

export const rasterSampleAtom = (image: GeoTIFFImage, longitude: number, latitude: number) => {
  let family = samples.get(image)
  if (!family) {
    family = Atom.family((point: string) => {
      const [lon, lat] = JSON.parse(point) as [number, number]
      return Atom.make(Effect.tryPromise({ try: () => sampleCcissRaster(image, lat, lon), catch: (e) => e })).pipe(
        Atom.withLabel(`cciss:raster-sample:${point}`),
      )
    })
    samples.set(image, family)
  }
  return family(JSON.stringify([longitude, latitude]))
}
