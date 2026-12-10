/**
 * Registries for unit tests and for code outside React (`docs/state-atoms.md`, **Tests**). A test
 * gives the capabilities as services and reads atoms as the page would, with no React.
 */
import * as Cause from 'effect/Cause'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { AsyncResult, AtomRegistry, type Atom } from 'effect/reactivity'
import { fixedClock } from './clock'
import { memoryStore } from './memoryStore'
import { servicesAtom } from './runtime'
import {
  DataFiles,
  Fetch,
  FileReadFailure,
  GeoTiff,
  GeoTiffUnavailable,
  LocalFiles,
  LocalStore,
  type DataFilesApi,
  type FetchFn,
  type GeoTiffModule,
  type KeptRecords,
  type LocalFile,
  type StorePlace,
  type ToolServices,
} from './services'
import type { WorkerHandle } from './worker'

/**
 * A registry with the given services. By default a read that needs the network or a GeoTIFF fails
 * the test, kept records live in memory for this registry alone, and the clock is the real one.
 */
export function testRegistry(
  options: {
    fetch?: (url: string, init?: RequestInit) => Promise<unknown>
    /** The GeoTIFF module a read gets (`import('geotiff')` in a test that reads one). */
    geoTiff?: () => Promise<GeoTiffModule>
    /** Kept records; `memoryStore()` by default. */
    store?: { open: (place: StorePlace) => KeptRecords }
    /**
     * PGMaps' data files. By default a path is its own URL and every read fails the test ("This
     * test gave no data files."); give the readers the test needs.
     */
    dataFiles?: Partial<DataFilesApi>
    /** Fixes the clock at this instant (`localDay`, `isoNow`). */
    now?: number | Date
    /** Replaces every service above. */
    services?: Layer.Layer<ToolServices>
    initialValues?: ReadonlyArray<readonly [Atom.Atom<unknown>, unknown]>
  } = {},
): AtomRegistry.AtomRegistry {
  const geoTiff = options.geoTiff
  let services: Layer.Layer<ToolServices> =
    options.services ??
    Layer.mergeAll(
      Layer.succeed(Fetch, {
        fetch: (options.fetch ?? (() => Promise.reject(Error('This test gave no fetch.')))) as unknown as FetchFn,
      }),
      Layer.succeed(GeoTiff, {
        open: geoTiff
          ? Effect.tryPromise({
              try: geoTiff,
              catch: () => new GeoTiffUnavailable({ message: 'geotiff failed to load.' }),
            })
          : Effect.fail(new GeoTiffUnavailable({ message: 'This test gave no GeoTIFF reader.' })),
      }),
      Layer.succeed(LocalStore, options.store ?? memoryStore()),
      Layer.succeed(DataFiles, {
        url: (path) => path,
        json: () => Promise.reject(Error('This test gave no data files.')),
        bytes: () => Promise.reject(Error('This test gave no data files.')),
        studyArea: () => Promise.reject(Error('This test gave no data files.')),
        ...options.dataFiles,
      }),
      Layer.succeed(LocalFiles, testLocalFiles(geoTiff)),
    )
  if (options.now !== undefined) {
    const millis = typeof options.now === 'number' ? options.now : options.now.getTime()
    services = Layer.merge(services, Layer.succeed(Clock.Clock, fixedClock(millis)))
  }
  return AtomRegistry.make({ initialValues: [...(options.initialValues ?? []), [servicesAtom, services]] })
}

/**
 * Files in a test are the runtime's own `Blob`s (Node has them), read whole or by slice. A GeoTIFF
 * is opened from its bytes with the test's GeoTIFF module (`testRegistry({ geoTiff })`), since
 * `fromBlob` needs a `FileReader` Node lacks.
 */
function testLocalFiles(geoTiff: (() => Promise<GeoTiffModule>) | undefined) {
  type Sliceable = { slice: (start?: number, end?: number) => Sliceable; arrayBuffer: () => Promise<ArrayBuffer> }
  const bytes = (file: LocalFile, range?: { start: number; end: number }) =>
    Effect.tryPromise({
      try: () => {
        const blob = file as unknown as Sliceable
        return (range ? blob.slice(range.start, range.end) : blob).arrayBuffer()
      },
      catch: (error) => new FileReadFailure({ message: error instanceof Error ? error.message : 'Unreadable.' }),
    })
  return {
    bytes,
    geoTiff: (file: LocalFile) =>
      geoTiff
        ? Effect.flatMap(bytes(file), (buffer) =>
            Effect.tryPromise({
              try: async () => (await geoTiff()).fromArrayBuffer(buffer),
              catch: (error) =>
                new FileReadFailure({ message: error instanceof Error ? error.message : 'Not a GeoTIFF.' }),
            }),
          )
        : Effect.fail(new FileReadFailure({ message: 'This test gave no GeoTIFF reader.' })),
  }
}

/**
 * Waits for an effectful atom to settle and returns its result, keeping it mounted meanwhile as a
 * reader on the page would.
 */
export async function settled<A, E>(
  registry: AtomRegistry.AtomRegistry,
  atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
): Promise<AsyncResult.AsyncResult<A, E>> {
  const release = registry.mount(atom)
  try {
    return await new Promise((resolve) => {
      const check = (result: AsyncResult.AsyncResult<A, E>) => {
        if (AsyncResult.isInitial(result) || result.waiting) return false
        resolve(result)
        return true
      }
      if (check(registry.get(atom))) return
      const stop = registry.subscribe(atom, (result) => {
        if (check(result)) queueMicrotask(stop)
      })
    })
  } finally {
    release()
  }
}

/** The settled value, or the test fails with the atom's error. */
export async function settledValue<A, E>(
  registry: AtomRegistry.AtomRegistry,
  atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
): Promise<A> {
  const result = await settled(registry, atom)
  if (AsyncResult.isSuccess(result)) return result.value
  throw AsyncResult.isFailure(result) ? Cause.squash(result.cause) : Error('The atom did not settle.')
}

/** One worker a test's `fakeWorkers` started: what it was sent, whether it was terminated, and its replies. */
export interface FakeWorker {
  sent: unknown[]
  terminated: boolean
  /** Replies as the worker would (`onmessage`). */
  answer: (data: unknown) => void
  /** Fails as the worker would outside an answer (`onerror`). */
  fail: (message: string) => void
}

/**
 * Fake workers for a worker factory atom (`registry.set(workerAtom, { start })`): each start is
 * recorded with what it was sent and whether it was terminated, and answers only when the test says.
 */
export function fakeWorkers() {
  const made: FakeWorker[] = []
  const start = (): WorkerHandle => {
    const handle: WorkerHandle = {
      onmessage: null,
      onerror: null,
      postMessage: (message) => void entry.sent.push(message),
      terminate: () => {
        entry.terminated = true
      },
    }
    const entry: FakeWorker = {
      sent: [],
      terminated: false,
      answer: (data) => handle.onmessage?.({ data }),
      fail: (message) => handle.onerror?.({ message }),
    }
    made.push(entry)
    return handle
  }
  return { made, start }
}

/** Lets pending effects, microtasks and timers up to `ms` run. */
export const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
