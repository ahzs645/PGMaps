/**
 * The search over every published boundary, on its worker (`docs/state-atoms.md`, **Workers**).
 * Portable.
 *
 * The first use opens the worker, which reads the catalogue and keeps it; each change of the text, the
 * filters or the page then asks it for that page alone. Leaving the page stops it.
 */
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import {
  noWorker,
  WorkerFailure,
  workerConnection,
  type WorkerConnection,
  type WorkerStarter,
} from '@/lib/state/worker'
import type { BoundarySearchFilters, BoundarySearchMatchMode, BoundaryTarget } from '@/lib/studyArea/searchIndex'
import type { BoundarySource, RegionLevel } from '@/lib/studyArea/types'
import type { BoundarySearchAsk, BoundarySearchReply } from '../boundarySearchProtocol'

export const SEARCH_PAGE_SIZE = 20
const FAILED = 'The boundary search stopped. Try again.'

export interface BoundarySearchOptions {
  match: BoundarySearchMatchMode
  group: string
  source: BoundarySource | ''
  level: RegionLevel | ''
}

export const NO_FILTERS: BoundarySearchOptions = { match: 'contains', group: '', source: '', level: '' }

export interface BoundarySearchState {
  query: string
  options: BoundarySearchOptions
  page: number
}

export const searchWorkerAtom = Atom.make<WorkerStarter>(noWorker('the boundary search')).pipe(
  Atom.keepAlive,
  Atom.withLabel('boundaries:search-worker'),
)

/** How many times the catalogue was asked for: none until the search is used, one more for each retry. */
export const searchAttemptAtom = Atom.make(0).pipe(Atom.keepAlive, Atom.withLabel('boundaries:search-attempt'))

export const searchStateAtom = Atom.make<BoundarySearchState>({ query: '', options: NO_FILTERS, page: 0 }).pipe(
  Atom.keepAlive,
  Atom.withLabel('boundaries:search-state'),
)

type Connection = WorkerConnection<BoundarySearchAsk, BoundarySearchReply>

export const searchConnectionAtom = Atom.make((get): Connection => {
  const connection = workerConnection<BoundarySearchAsk, BoundarySearchReply>(get(searchWorkerAtom).start, {
    idOf: (reply) => reply.id,
    last: () => true,
    failure: (reply) => (reply.type === 'error' ? reply.error : undefined),
    startFailure: FAILED,
  })
  get.addFinalizer(() => connection.stop())
  return connection
}).pipe(Atom.withLabel('boundaries:search-connection'))

/** Asks once, and takes the answer of the kind asked for. */
const answer = <Kind extends BoundarySearchAsk['type']>(
  connection: Connection,
  ask: Extract<BoundarySearchAsk, { type: Kind }>,
) =>
  connection.ask(ask).pipe(
    Stream.runHead,
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(new WorkerFailure({ message: FAILED })),
        onSome: (reply) => Effect.succeed(reply as Extract<BoundarySearchReply, { type: Kind }>),
      }),
    ),
  )

const filtersOf = (options: BoundarySearchOptions): BoundarySearchFilters => ({
  match: options.match,
  group: options.group || undefined,
  source: options.source || undefined,
  level: options.level || undefined,
})

/** What the catalogue holds, or `null` before the search is used. */
export const searchFacetsAtom = Atom.make((get) => {
  if (get(searchAttemptAtom) === 0) return Effect.succeed(null)
  return answer<'open'>(get(searchConnectionAtom), { type: 'open' }).pipe(Effect.map((reply) => reply.facets))
}).pipe(Atom.withLabel('boundaries:search-facets'))

/** The page of matches to show, or `null` while there is too little text to search for. */
export const searchPageAtom = Atom.make((get) => {
  const { query, options, page } = get(searchStateAtom)
  if (query.trim().length < 2 || get(searchAttemptAtom) === 0) return Effect.succeed(null)
  // Asked before the catalogue is read, it waits for it in the worker.
  return answer<'page'>(get(searchConnectionAtom), {
    type: 'page',
    query,
    filters: filtersOf(options),
    page,
    pageSize: SEARCH_PAGE_SIZE,
  }).pipe(Effect.map((reply) => reply.result))
}).pipe(Atom.withLabel('boundaries:search-page'))

/** Every match of a search, for selecting them all on the map. */
export const searchTargets = (
  connection: Connection,
  { query, options }: BoundarySearchState,
): Effect.Effect<BoundaryTarget[], { readonly message: string }> =>
  answer<'targets'>(connection, { type: 'targets', query, filters: filtersOf(options) }).pipe(
    Effect.map((reply) => reply.targets),
  )
