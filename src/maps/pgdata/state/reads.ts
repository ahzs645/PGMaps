/**
 * How PG Data's atoms reach its data files (`docs/state-atoms.md`, **Services**). Portable.
 *
 * The shared services give `fetch`, which the RFC's ArcGIS read takes. The map's own files need more
 * than `fetch`: a path resolved for this deploy and its data hosts (`withBase`), gzip inflated and a
 * static host's HTML fallback refused (`fetchJson`), and the study-area boundaries
 * (`loadStudyAreaRegions`). Those modules name browser globals, so the browser's are given through
 * `ToolState` by `state/web.ts`, and a test gives its own. With none given, every read fails by name.
 */
import * as Data from 'effect/Data'
import { Atom } from 'effect/reactivity'
import type { FloodBasinCollection } from '../floodData'

export interface PgDataReads {
  /** A `/data/...` path resolved for this deploy (`withBase`). */
  url: (path: string) => string
  /** A data file's JSON, gzip inflated (`fetchJson`). */
  json: <T>(path: string, signal?: AbortSignal) => Promise<T>
  /** The RFC's snow basins (`loadStudyAreaRegions('bcRfc', 'rfcSnowBasin')` as a collection). */
  floodBasins: (signal?: AbortSignal) => Promise<FloodBasinCollection>
  /** Where the RFC's feature services are (`BC_RFC_ARCGIS_ROOT`). */
  rfcRoot: string
}

const refuse = () => Promise.reject(Error('No data reader was given: mount PG Data in ToolState.'))

export const pgDataReadsAtom = Atom.make<PgDataReads>({
  url: (path) => path,
  json: refuse,
  floodBasins: refuse,
  rfcRoot: '',
}).pipe(Atom.keepAlive, Atom.withLabel('pgdata:reads'))

/** A read failed; `message` is what the tab prints. */
export class PgDataReadFailure extends Data.TaggedError('PgDataReadFailure')<{ readonly message: string }> {}

export const failureMessage = (fallback: string) => (error: unknown) =>
  new PgDataReadFailure({ message: error instanceof Error && error.message ? error.message : fallback })

/**
 * The `/misc` tab shown, as `MiscDataSection` reads it from the address. The address stays the
 * source (AGENTS.md, **Shared UI**); this mirrors it so a tab's read starts and stops with the tab.
 * A `MiscDataTab`, kept a string so this module needs nothing from the tab bar's icons.
 */
export const miscTabAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive, Atom.withLabel('pgdata:misc-tab'))
