/**
 * Review → *Forest stewardship plan*'s reads (`acquire/FspPanel.tsx`), each on the reviewer's click
 * and for the panel's life (`docs/state-atoms.md`, **A read started by a click**): the units over
 * the block, the plans' amendments, and the opening's stocking standards. They write nothing into
 * the plan: only what the reviewer states is kept. The readers in `acquire/fsp.ts` are unchanged and
 * take `fetch`. The panel owns each run: a second click or leaving the panel aborts it.
 *
 * Portable.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import { readFspAmendments, readFspUnits, readStandardsRegimes } from '../acquire/fsp'
import { groundFootprint } from '../ground/record'
import type { Block, Plan } from '../plan'
import { loaded, readFailure } from '@/lib/state/reads'

/** The forest development units over the block shape as it stood when clicked. */
export const fspUnitsReadAtom = toolRuntime
  .fn((ask: { plan: Plan; block: Block; schedule: string }) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const { shape } = groundFootprint(ask.plan, ask.block, ask.schedule)
      const { groundOverlay } = yield* loaded(() => import('../oldForest/oldForest'))
      const { units, truncated } = yield* Effect.tryPromise({
        try: (signal) => readFspUnits({ footprint: shape.geometry, fetch, signal, measure: groundOverlay.measure }),
        catch: readFailure,
      })
      if (truncated)
        return yield* Effect.fail(readFailure(new Error('Incomplete FDU read. Check the provincial layer.')))
      return units
    }),
  )
  .pipe(Atom.withLabel('block-planning:fsp-units-read'))

/** Each named plan's amendments as the layer holds them. */
export const fspAmendmentsReadAtom = toolRuntime
  .fn((fspIds: readonly string[]) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const { rows, truncated } = yield* Effect.tryPromise({
        try: (signal) => readFspAmendments({ fspIds, fetch, signal }),
        catch: readFailure,
      })
      if (truncated)
        return yield* Effect.fail(readFailure(new Error('Incomplete amendment history. Check the provincial layer.')))
      return rows
    }),
  )
  .pipe(Atom.withLabel('block-planning:fsp-amendments-read'))

/** The opening's stocking standards regimes from RESULTS. */
export const fspStandardsReadAtom = toolRuntime
  .fn((opening: string) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      return yield* Effect.tryPromise({
        try: (signal) => readStandardsRegimes({ opening, fetch, signal }),
        catch: readFailure,
      })
    }),
  )
  .pipe(Atom.withLabel('block-planning:fsp-standards-read'))
