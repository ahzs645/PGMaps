/**
 * Step 4's Board check (`BoardCheckSection.tsx`), as atoms (`docs/state-atoms.md`, **Workers** and
 * **A read started by a click**). The reviewer's click runs the patch calculation on the baseline
 * alone in `boardCheck.worker.ts`; the answer is kept in the plan (`checks.board`), keyed to the
 * area and baseline the click saw, as the component did. It never starts or feeds the patch run.
 *
 * The panel owns the run (`useOwnedRun`): leaving it, Cancel or a second click terminates the worker.
 *
 * Portable: the browser's worker is given by `state/web.ts`.
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { isoNow } from '@/lib/state/clock'
import { toolRuntime } from '@/lib/state/runtime'
import { noWorker, workerCall, type WorkerStarter } from '@/lib/state/worker'
import type { BoardCheck } from '../boardCheck'
import { setCheck } from '../edits'
import type { Plan } from '../plan'
import { boardCheckKey, type BoardCheckRecord } from '../records'
import { planAtom } from './plan'

/** What the plan keeps of a check: each year's modelled shares and young hectares. */
export const boardCheckRecord = (check: BoardCheck, key: string, ranOn: string): BoardCheckRecord => ({
  ranOn,
  key,
  firesLeftOut: check.firesLeftOut,
  years: check.years.map((y) => ({
    year: y.year,
    shares: y.modelled.classes.map((c) => c.percent),
    totalHa: y.modelled.totalHa,
    unclassifiedHa: y.modelled.unclassifiedHa,
  })),
})

/** How the check's worker is started: `state/web.ts` gives the browser's, a test its own. */
export const boardCheckWorkerAtom = Atom.make<WorkerStarter>(noWorker('the Board check')).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:board-check-worker'),
)

/** The check could not be run; `message` is what the panel prints. */
export class BoardCheckFailure extends Data.TaggedError('BoardCheckFailure')<{ readonly message: string }> {}

/** How a finished run ended: its record kept in the plan, or nothing published for the unit. */
export type BoardCheckOutcome = 'kept' | 'none'

/**
 * The click: the plan as it stood when clicked. A record is written into the plan only when the
 * worker answers; a failure is the worker's own message, shown by the panel.
 */
// Through the tool's runtime, so the day it stamps is the registry's clock (a test's fixed day).
export const boardCheckRunAtom = toolRuntime
  .fn((plan: Plan, get) =>
    Effect.gen(function* () {
      const key = boardCheckKey(plan)
      const ranOn = (yield* isoNow).slice(0, 10)
      const answer = yield* workerCall<{ result?: BoardCheck | null; error?: string }>(
        get(boardCheckWorkerAtom).start,
        { plan: { ...plan, reviews: {}, landscape: {}, packs: [], zones: undefined, checks: undefined } },
        { startFailure: 'The check could not start.' },
      )
      if (answer.error) return yield* new BoardCheckFailure({ message: answer.error })
      if (!answer.result) return 'none' as BoardCheckOutcome
      const kept = boardCheckRecord(answer.result, key, ranOn)
      get.registry.update(planAtom, (p) => setCheck(p, 'board', kept))
      return 'kept' as BoardCheckOutcome
    }).pipe(
      Effect.scoped,
      Effect.catchTag('WorkerFailure', (failure) => Effect.fail(new BoardCheckFailure({ message: failure.message }))),
    ),
  )
  .pipe(Atom.withLabel('block-planning:board-check-run'))
