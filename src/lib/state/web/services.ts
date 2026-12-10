/**
 * The browser's services (`docs/state-atoms.md`, **Services**): what `ToolState` and the web app's
 * registry give every atom. Web only; a phone gives its own layer of the same services.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { withBase } from '@/lib/dataUrl'
import { fetchBytes, fetchJson } from '@/lib/fetchJson'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import {
  DataFiles,
  Fetch,
  FileReadFailure,
  GeoTiff,
  GeoTiffUnavailable,
  LocalFiles,
  LocalStore,
  type LocalFile,
  type StudyAreaCollection,
  type ToolServices,
} from '../services'
import { indexedDbStore } from './indexedDbStore'

const messageOf = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback

/** A `LocalFile` is the `Blob` (or `File`) the person chose; nothing else makes one in the browser. */
const blobOf = (file: LocalFile) => file as Blob

export const webServices: Layer.Layer<ToolServices> = Layer.mergeAll(
  // Called through an arrow so the browser's `fetch` is never called with another `this`.
  Layer.succeed(Fetch, { fetch: (input, init) => globalThis.fetch(input, init) }),
  Layer.succeed(GeoTiff, {
    open: Effect.tryPromise({
      try: () => openGeoTiffModule(),
      catch: (error) =>
        new GeoTiffUnavailable({
          message: error instanceof Error ? error.message : 'The GeoTIFF reader could not be loaded.',
        }),
    }),
  }),
  Layer.succeed(LocalStore, indexedDbStore()),
  Layer.succeed(DataFiles, {
    url: (path) => withBase(path),
    json: (path, signal) => fetchJson(path, signal),
    bytes: async (path, signal) => (await fetchBytes(path, signal)).bytes,
    // Loaded when asked: the study-area modules are large and most tools never read one.
    studyArea: async (source, level, signal) => {
      const { loadStudyAreaRegions, studyAreaRegionsToFeatureCollection } = await import('@/lib/studyArea')
      const regions = await loadStudyAreaRegions(
        source as Parameters<typeof loadStudyAreaRegions>[0],
        level as Parameters<typeof loadStudyAreaRegions>[1],
        signal,
      )
      return studyAreaRegionsToFeatureCollection(regions) as StudyAreaCollection
    },
  }),
  Layer.succeed(LocalFiles, {
    bytes: (file, range) =>
      Effect.tryPromise({
        try: () => (range ? blobOf(file).slice(range.start, range.end) : blobOf(file)).arrayBuffer(),
        catch: (error) => new FileReadFailure({ message: messageOf(error, 'The file could not be read.') }),
      }),
    geoTiff: (file) =>
      Effect.tryPromise({
        try: async () => (await openGeoTiffModule()).fromBlob(blobOf(file)),
        catch: (error) => new FileReadFailure({ message: messageOf(error, 'The GeoTIFF could not be opened.') }),
      }),
  }),
)
