/**
 * The capabilities PGMaps' asynchronous code is given (`docs/state-atoms.md`, **Services**). A
 * calculation module still takes `fetch` (or a raster reader, jsPDF…) as an argument and touches no
 * DOM or network itself; the atom that calls it takes the capability from these services, and a test
 * gives its own through `testRegistry({ services })`.
 *
 * Portable: this module names no browser global and imports no React, so a phone can give its own
 * services. The browser's are built in `web/services.ts`, never here.
 */
import * as Context from 'effect/Context'
import * as Data from 'effect/Data'
import type * as Effect from 'effect/Effect'

/** `fetch` as PGMaps' modules take it. */
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

/** The network. Every atom that reads one takes `fetch` from here, never from `globalThis`. */
export class Fetch extends Context.Service<Fetch, { readonly fetch: FetchFn }>()('pgmaps/Fetch') {}

/** The `geotiff` module with PGMaps' decoders registered (`src/lib/geotiff/geotiffModule.ts`). */
export type GeoTiffModule = typeof import('geotiff')

/** The GeoTIFF reader could not be loaded. */
export class GeoTiffUnavailable extends Data.TaggedError('GeoTiffUnavailable')<{ readonly message: string }> {}

/**
 * The GeoTIFF reader. In the browser it is `openGeoTiffModule()`, which registers the LERC and LZMA
 * decoders before anything is read (AGENTS.md, **Raster file formats**): an atom that reads a
 * person's GeoTIFF takes it from here, never from `import('geotiff')`.
 */
export class GeoTiff extends Context.Service<
  GeoTiff,
  { readonly open: Effect.Effect<GeoTiffModule, GeoTiffUnavailable> }
>()('pgmaps/GeoTiff') {}

/** Where kept records live: one object store of one database, opened at its own version. */
export interface StorePlace {
  /** The database's name, exactly as the tool's own code names it (listed in `STORE_CATALOGUE`). */
  readonly database: string
  /** The version the tool opens it at. A higher version than the tool's own code uses breaks that code's open. */
  readonly version: number
  /** The object store read and written. */
  readonly store: string
  /**
   * Every object store the database holds at `version` (out-of-line keys), created on an upgrade
   * when missing. A database whose stores need key paths or indexes keeps its own opener.
   */
  readonly stores: ReadonlyArray<string>
}

/** A kept record could not be read or written; `message` is what the page prints. */
export class StoreFailure extends Data.TaggedError('StoreFailure')<{ readonly message: string }> {}

/** One object store's records, by key. Values are kept as given (structured clone in the browser). */
export interface KeptRecords {
  readonly get: <A>(key: string) => Effect.Effect<A | undefined, StoreFailure>
  readonly set: (key: string, value: unknown) => Effect.Effect<void, StoreFailure>
  readonly remove: (key: string) => Effect.Effect<void, StoreFailure>
  readonly keys: Effect.Effect<ReadonlyArray<string>, StoreFailure>
}

/**
 * Records kept on this device: IndexedDB in the browser, a map in a test's registry. A place keeps
 * the database, version and store names the tool used before (`docs/state-atoms.md`, **What must
 * not change**).
 */
export class LocalStore extends Context.Service<LocalStore, { readonly open: (place: StorePlace) => KeptRecords }>()(
  'pgmaps/LocalStore',
) {}

/**
 * Every service a tool's atoms may ask for. Add a capability here, then its browser layer in
 * `web/services.ts` and its test default in `testing.ts`. The clock is Effect's own (`effect/Clock`,
 * read through `clock.ts`), present in every runtime; a test fixes it with `testRegistry({ now })`.
 */
export type ToolServices = Fetch | GeoTiff | LocalStore
