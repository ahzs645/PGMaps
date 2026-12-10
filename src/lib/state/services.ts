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

/** A study area's regions as one collection (`studyAreaRegionsToFeatureCollection`). */
export type StudyAreaCollection = GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>

/** PGMaps' own data files, as the browser reaches them. */
export interface DataFilesApi {
  /** A `/data/...` path resolved for this deploy and its data hosts (`withBase`, `docs/data-hosts.md`). */
  readonly url: (path: string) => string
  /** A data file's JSON, gzip inflated and a static host's HTML fallback refused (`fetchJson`). */
  readonly json: <T>(path: string, signal?: AbortSignal) => Promise<T>
  /** A data file's bytes (`fetchBytes`); a missing file rejects with `status` 404 (`dataFileStatus`). */
  readonly bytes: (path: string, signal?: AbortSignal) => Promise<Uint8Array>
  /**
   * A study area's regions (`loadStudyAreaRegions(source, level)`) as one collection. `source` and
   * `level` are `@/lib/studyArea`'s `BoundarySource` and `RegionLevel`, kept strings here so this
   * module imports nothing from the study area's modules.
   */
  readonly studyArea: (source: string, level: string, signal?: AbortSignal) => Promise<StudyAreaCollection>
}

/**
 * PGMaps' data files (`docs/state-atoms.md`, **Services**): what `withBase`, `fetchJson`,
 * `fetchBytes` and the study-area loaders give a page, for atoms. Every data URL still goes through
 * `withBase` (AGENTS.md, **Data hosts**): the browser's layer is those functions.
 */
export class DataFiles extends Context.Service<DataFiles, DataFilesApi>()('pgmaps/DataFiles') {}

/** The HTTP status a data file's read failed with (404 for a missing file), if it says one. */
export const dataFileStatus = (error: unknown): number | undefined => {
  const status = typeof error === 'object' && error !== null ? (error as { status?: unknown }).status : undefined
  return typeof status === 'number' ? status : undefined
}

/**
 * A file the person chose: a browser `File` or `Blob`, held by a portable module without naming
 * either. Only the `LocalFiles` service reads one.
 */
export interface LocalFile {
  readonly size: number
  readonly name?: string
  readonly type?: string
}

/** An opened GeoTIFF (`geotiff`'s `GeoTIFF`). Close it when done (`close()`). */
export type GeoTiffFile = Awaited<ReturnType<GeoTiffModule['fromArrayBuffer']>>

/** A chosen file could not be read; `message` is what the page prints. */
export class FileReadFailure extends Data.TaggedError('FileReadFailure')<{ readonly message: string }> {}

/**
 * Files the person chose (`docs/state-atoms.md`, **Services**). In the browser a GeoTIFF is opened
 * with `fromBlob` after PGMaps' decoders are registered, so it is read in slices and never whole.
 */
export class LocalFiles extends Context.Service<
  LocalFiles,
  {
    /** The file's bytes, or `[start, end)` of them. */
    readonly bytes: (
      file: LocalFile,
      range?: { start: number; end: number },
    ) => Effect.Effect<ArrayBuffer, FileReadFailure>
    /** The file opened as a GeoTIFF. The caller closes it. */
    readonly geoTiff: (file: LocalFile) => Effect.Effect<GeoTiffFile, FileReadFailure>
  }
>()('pgmaps/LocalFiles') {}

/**
 * Every service a tool's atoms may ask for. Add a capability here, then its browser layer in
 * `web/services.ts`, its refusal in `runtime.ts`'s `missingServices` and its test default in
 * `testing.ts`. The clock is Effect's own (`effect/Clock`, read through `clock.ts`), present in every
 * runtime; a test fixes it with `testRegistry({ now })`.
 */
export type ToolServices = Fetch | GeoTiff | LocalStore | DataFiles | LocalFiles
