/**
 * The runtime every tool's effectful atoms run on (`docs/state-atoms.md`, **Services**).
 *
 * `servicesAtom` holds the layer of services, and `toolRuntime` builds it once per registry. Nothing
 * here knows a platform: the browser's services are given by `web/ToolState.tsx` (and the web app's
 * registry, `web/appRegistry.ts`), a test's by `testRegistry`. A registry made with neither fails
 * each read with a message naming the missing service rather than reaching a network. Portable.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { Atom } from 'effect/reactivity'
import {
  DataFiles,
  Fetch,
  FileReadFailure,
  GeoTiff,
  GeoTiffUnavailable,
  LocalFiles,
  LocalStore,
  StoreFailure,
  type ToolServices,
} from './services'

const missing = (service: string) =>
  `No ${service} was given: mount the tool in ToolState, or give the test registry one.`

/** Services that refuse: what a registry has until a platform gives its own. */
export const missingServices: Layer.Layer<ToolServices> = Layer.mergeAll(
  Layer.succeed(Fetch, { fetch: () => Promise.reject(Error(missing('fetch'))) }),
  Layer.succeed(GeoTiff, { open: Effect.fail(new GeoTiffUnavailable({ message: missing('GeoTIFF reader') })) }),
  Layer.succeed(LocalStore, {
    open: () => {
      const refuse = Effect.fail(new StoreFailure({ message: missing('local store') }))
      return { get: () => refuse, set: () => refuse, remove: () => refuse, keys: refuse }
    },
  }),
  Layer.succeed(DataFiles, {
    url: (path) => path,
    json: () => Promise.reject(Error(missing('data file reader'))),
    bytes: () => Promise.reject(Error(missing('data file reader'))),
    studyArea: () => Promise.reject(Error(missing('data file reader'))),
  }),
  Layer.succeed(LocalFiles, {
    bytes: () => Effect.fail(new FileReadFailure({ message: missing('file reader') })),
    geoTiff: () => Effect.fail(new FileReadFailure({ message: missing('file reader') })),
  }),
)

/** The layer the registry's runtime is built from. A platform or a test starts it with its own. */
export const servicesAtom = Atom.make<Layer.Layer<ToolServices>>(missingServices).pipe(
  Atom.keepAlive,
  Atom.withLabel('pgmaps:services'),
)

export const toolRuntime = Atom.runtime((get) => get(servicesAtom))
