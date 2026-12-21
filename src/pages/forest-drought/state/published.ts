/**
 * The published forDRAT table, read once for the page as an effect atom (`docs/state-atoms.md`,
 * **Async reads**). Retry is a new attempt number; a read still going when the page leaves, or when a
 * retry supersedes it, is aborted. A read slower than `PUBLISHED_TIMEOUT_MS` fails with the message
 * the page has always shown. Portable: the loader comes from `publishedLoaderAtom`, given by
 * `state/web.ts` (`loadPublishedDataset`, which fetches and checks the pinned checksum).
 */
import * as Data from 'effect/Data'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import type { PublishedDataset } from '@/features/forest-drought/published'

export const PUBLISHED_TIMEOUT_MS = 30_000
export const PUBLISHED_TIMEOUT_MESSAGE =
  'Published data took longer than 30 seconds to load. Check your connection and retry.'

export class PublishedReadFailure extends Data.TaggedError('PublishedReadFailure')<{ readonly message: string }> {}

export interface PublishedLoader {
  readonly load: (signal: AbortSignal) => Promise<PublishedDataset>
}

/** The table's loader: the browser's from `state/web.ts`, a test's fake. */
export const publishedLoaderAtom = Atom.make<PublishedLoader>({
  load: () => Promise.reject(Error('No published table loader was given.')),
}).pipe(Atom.keepAlive, Atom.withLabel('forest-drought:published-loader'))

/** Bumped by Retry: a new attempt reads again. */
export const publishedAttemptAtom = Atom.make(0).pipe(
  Atom.keepAlive,
  Atom.withLabel('forest-drought:published-attempt'),
)

export const publishedDatasetAtom = Atom.make((get) => {
  get(publishedAttemptAtom)
  const { load } = get(publishedLoaderAtom)
  return Effect.tryPromise({
    try: (signal) => load(signal),
    catch: (cause) =>
      new PublishedReadFailure({ message: cause instanceof Error ? cause.message : 'Published data could not load.' }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: Duration.millis(PUBLISHED_TIMEOUT_MS),
      orElse: () => Effect.fail(new PublishedReadFailure({ message: PUBLISHED_TIMEOUT_MESSAGE })),
    }),
  )
}).pipe(Atom.keepAlive, Atom.withLabel('forest-drought:published-dataset'))
