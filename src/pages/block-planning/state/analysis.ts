/**
 * The patch calculation, as atoms (`docs/state-atoms.md`, **Workers** and **What starts a run**).
 *
 * Only what changes the calculation starts a run: the area, the baseline, the blocks and the
 * schedules (compared by identity, as `edits.ts` replaces what it changes), and the schedule and
 * year on the map. Reviews, stream crossings, the records asked for, the rationale and the ground
 * reads never do: `calculationInputAtom` keeps its value while those change, so the run atom below
 * it is not rebuilt. While a run is going the last result stays on screen.
 */
import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { noWorker, workerCall, WorkerFailure, type WorkerStarter } from '@/lib/state/worker'
import type { Plan } from '../plan'
import { landscapeReady, type PlanAnalysis } from '../planAnalysis'
import { planAtom } from './plan'
import { shownAtom, type Shown } from './shown'

/** What the page shows of the calculation. */
export type AnalysisState =
  | { status: 'not-ready'; reason: string }
  | { status: 'running'; previous?: PlanAnalysis }
  | { status: 'ready'; result: PlanAnalysis }
  | { status: 'failed'; error: string }

interface CalculationInput {
  /** What the worker is sent: the plan without anything that does not change the figures. */
  input: { plan: Plan; shown: Shown }
  reason: string | null
}

const sameCalculation = (a: CalculationInput, b: CalculationInput) =>
  a.reason === b.reason &&
  a.input.plan.area === b.input.plan.area &&
  a.input.plan.baseline === b.input.plan.baseline &&
  a.input.plan.blocks === b.input.plan.blocks &&
  a.input.plan.schedules === b.input.plan.schedules &&
  a.input.shown.schedule === b.input.shown.schedule &&
  a.input.shown.year === b.input.shown.year

export const calculationInputAtom = Atom.make((get): CalculationInput => {
  const plan = get(planAtom)
  const shown = get(shownAtom)
  return {
    input: {
      plan: {
        ...plan,
        reviews: {},
        history: undefined,
        rangeReviews: undefined,
        groundReads: undefined,
        crossings: undefined,
        acquisition: undefined,
        landscape: {},
        packs: [],
        zones: undefined,
      },
      shown: { schedule: shown.schedule, year: shown.year },
    },
    reason: landscapeReady(plan),
  }
}).pipe(Atom.withEquality(sameCalculation), Atom.withLabel('block-planning:calculation-input'))

/**
 * How the calculation's worker is started: `state/web.ts` gives the browser's through `ToolState`,
 * a test's registry its own.
 */
export const planWorkerAtom = Atom.make<WorkerStarter>(noWorker('the patch calculation')).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:plan-worker'),
)

/** The last result a run gave, kept through later runs, failures and not-ready plans. */
export const lastAnalysisAtom = Atom.make<PlanAnalysis | undefined>(undefined).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:last-analysis'),
)

/** The run for the current input: one worker, terminated when it answers, when the input changes or nobody reads it. */
export const analysisRunAtom = Atom.make((get) => {
  const { input, reason } = get(calculationInputAtom)
  if (reason) return Effect.succeed<PlanAnalysis | undefined>(undefined)
  const { start } = get(planWorkerAtom)
  return workerCall<{ result?: PlanAnalysis; error?: string }>(start, input, {
    startFailure: 'The patch calculation could not start.',
  }).pipe(
    Effect.flatMap((answer) => (answer.error ? Effect.fail(answer.error) : Effect.succeed(answer.result))),
    Effect.tap((result) => Effect.sync(() => result && get.set(lastAnalysisAtom, result))),
  )
}).pipe(Atom.withLabel('block-planning:analysis-run'))

export const analysisAtom = Atom.make((get): AnalysisState => {
  const { reason } = get(calculationInputAtom)
  if (reason) return { status: 'not-ready', reason }
  const run = get(analysisRunAtom)
  if (AsyncResult.isInitial(run) || run.waiting) return { status: 'running', previous: get(lastAnalysisAtom) }
  if (AsyncResult.isFailure(run)) {
    const error = AsyncResult.error(run)
    return {
      status: 'failed',
      error:
        error._tag === 'Some'
          ? error.value instanceof WorkerFailure
            ? error.value.message
            : error.value
          : 'The patch calculation failed.',
    }
  }
  return { status: 'ready', result: run.value! }
}).pipe(Atom.withLabel('block-planning:analysis'))
