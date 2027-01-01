/**
 * Review → *Tenure records*, as atoms (`docs/state-atoms.md`, **A read started by a click**). The
 * read is the reviewer's click; what it found is kept for the page's life in `keptTenureReadAtom`,
 * and `currentTenureRead` shows it only while it describes the block's footprint as it stands. The
 * read itself (`readTenureSignals`) is unchanged and still takes `fetch` as an argument.
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { localDay } from '@/lib/state/clock'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import { groundFootprint } from '../ground/record'
import type { Block, Plan } from '../plan'
import { readTenureSignals, type TenureSignalsRead } from '../review/tenureSignals'

/** A read kept for the session, with the block, schedule and footprint it was made for. */
export interface KeptTenureRead {
  block: string
  schedule: string
  footprint: string
  read: TenureSignalsRead
}

/** The last tenure read that finished, for whichever block it was made. */
export const keptTenureReadAtom = Atom.make<KeptTenureRead | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:kept-tenure-read'),
)

export class TenureReadFailure extends Data.TaggedError('TenureReadFailure')<{ readonly message: string }> {}

/**
 * The click: reads the block's tenure records as the plan stood when it was clicked and keeps them.
 * A second click supersedes the first, which is aborted.
 */
export const tenureReadAtom = toolRuntime
  .fn((request: { plan: Plan; block: Block; schedule: string }, get) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const { shape, signature } = groundFootprint(request.plan, request.block, request.schedule)
      const { groundOverlay } = yield* Effect.promise(() => import('../oldForest/oldForest'))
      const readOn = yield* localDay
      const read = yield* Effect.tryPromise({
        try: (signal) =>
          readTenureSignals({
            footprint: shape.geometry,
            fetch,
            signal,
            measure: groundOverlay.measure,
            readOn,
          }),
        catch: (e) => new TenureReadFailure({ message: e instanceof Error ? e.message : 'The read failed.' }),
      })
      const kept: KeptTenureRead = { block: request.block.id, schedule: request.schedule, footprint: signature, read }
      get.set(keptTenureReadAtom, kept)
      return kept
    }),
  )
  .pipe(Atom.withLabel('block-planning:tenure-read'))
