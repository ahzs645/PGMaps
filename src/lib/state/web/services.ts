/**
 * The browser's services (`docs/state-atoms.md`, **Services**): what `ToolState` and the web app's
 * registry give every atom. Web only; a phone gives its own layer of the same services.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import { Fetch, GeoTiff, GeoTiffUnavailable, LocalStore, type ToolServices } from '../services'
import { indexedDbStore } from './indexedDbStore'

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
)
