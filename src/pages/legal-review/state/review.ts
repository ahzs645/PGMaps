/**
 * The review open in the legal review tool, as atoms (`docs/state-atoms.md`, **A page hook's `useState` cluster**): the
 * review file, the notes it opened with, the case chosen, the scope new cases take and the map's framing, each started
 * from the page's props through `ToolState`. Every change to the file still goes through `reviewFile.ts`'s plain
 * functions; the page applies them with `setFile((f) => updateCase(f, …))`.
 *
 * Keeping the review in this browser is `reviewSaveAtom`: 400 ms after the file last changed it is written through
 * `reviewStoreAtom` (the browser's store is `store.ts`'s Dexie database, given by `state/web.ts`). A newer change
 * interrupts the wait, as the cleared timer did. Portable.
 */
import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { afterQuiet } from '@/lib/state/quiet'
import type { ReviewScopeId } from '@/lib/legal/review/scopes'
import { emptyReviewFile, type ReviewFile } from '../reviewFile'

/** The review being worked on. */
export const reviewFileAtom = Atom.make<ReviewFile>(emptyReviewFile()).pipe(
  Atom.keepAlive,
  Atom.withLabel('legal-review:file'),
)

/** What opening the review changed in it (`parseReviewFile`'s notes), until dismissed. */
export const openNotesAtom = Atom.make<string[]>([]).pipe(Atom.keepAlive, Atom.withLabel('legal-review:open-notes'))

/** The case chosen on the map, in the findings and in the steps. */
export const selectedCaseAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('legal-review:selected-case'),
)

/** The scope a new or imported case takes. */
export const newCaseScopeAtom = Atom.make<ReviewScopeId>('block').pipe(
  Atom.keepAlive,
  Atom.withLabel('legal-review:new-case-scope'),
)

/** Bumped to frame every case's shape on the map again. */
export const fitKeyAtom = Atom.make(0).pipe(Atom.keepAlive, Atom.withLabel('legal-review:fit-key'))

/**
 * Whether the review is kept in this browser: false only while the stored review could not be opened, until the
 * reviewer opens or starts one.
 */
export const savingAtom = Atom.make(true).pipe(Atom.keepAlive, Atom.withLabel('legal-review:saving'))

/** Where the review is kept. The browser's is `store.ts` (`state/web.ts`); a test's its own. */
export interface ReviewStore {
  readonly keep: (file: ReviewFile) => Promise<void>
}

export const reviewStoreAtom = Atom.make<ReviewStore>({
  keep: () => Promise.reject(Error('No review store was given: mount the tool in ToolState.')),
}).pipe(Atom.keepAlive, Atom.withLabel('legal-review:store'))

/** How long the file must stand still before it is written (ms). */
export const SAVE_DELAY_MS = 400

/** The last write's outcome: `off` while nothing is kept (`savingAtom`). */
export type SaveOutcome = 'off' | 'kept' | 'failed'

export const reviewSaveAtom = Atom.make((get) => {
  const file = get(reviewFileAtom)
  if (!get(savingAtom)) return Effect.succeed<SaveOutcome>('off')
  const store = get(reviewStoreAtom)
  return afterQuiet(
    SAVE_DELAY_MS,
    Effect.tryPromise(() => store.keep(file)),
  ).pipe(
    Effect.as<SaveOutcome>('kept'),
    Effect.catch(() => Effect.succeed<SaveOutcome>('failed')),
  )
}).pipe(Atom.withLabel('legal-review:save'))

export const STORAGE_BROKEN_TEXT =
  'The stored review could not be opened, so nothing is saved in this browser until you open or start one.'
export const SAVE_FAILED_TEXT = 'This browser did not keep the review. Save the review file to keep a copy.'

/**
 * The save's line in the header: the last outcome's, kept while the next write waits, so a failure stays until a write
 * succeeds; empty before the first write has answered.
 */
export const saveErrorAtom = Atom.make((get) => {
  const result = get(reviewSaveAtom)
  if (!AsyncResult.isSuccess(result)) return ''
  return result.value === 'off' ? STORAGE_BROKEN_TEXT : result.value === 'failed' ? SAVE_FAILED_TEXT : ''
}).pipe(Atom.withLabel('legal-review:save-error'))

/** The page's starting values: the review it opened with and whether this browser's copy could be read. */
export function reviewStart(file: ReviewFile, notes: string[], storageBroken: boolean) {
  return [
    [reviewFileAtom, file],
    [openNotesAtom, notes],
    [selectedCaseAtom, file.cases[0]?.id ?? null],
    [savingAtom, !storageBroken],
  ] as const
}
