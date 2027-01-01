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
import * as Stream from 'effect/Stream'
import * as Option from 'effect/Option'
import {
  exclusiveAsks,
  noWorker,
  workerConnection,
  WorkerFailure,
  WorkerStopped,
  type WorkerStarter,
} from '@/lib/state/worker'
import type { Plan } from '../plan'
import { landscapeReady, type PlanAnalysis } from '../planAnalysis'
import { wholeUnit } from '../targetReading'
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

type Reply = { id: number; result?: PlanAnalysis; error?: string }
const last = () => true
/**
 * The page's one patch worker. It stays between runs with the joins it has made, so an edit is quick
 * after the first run; a run still going when its input changes is stopped, worker and all.
 */
const planConnectionAtom = Atom.make((get) => {
  const connection = workerConnection<CalculationInput['input'], Reply>(get(planWorkerAtom).start, {
    idOf: (reply) => reply.id,
    last,
    failure: (reply) => reply.error,
    startFailure: 'The patch calculation could not start.',
  })
  get.addFinalizer(() => connection.stop())
  return exclusiveAsks(connection, { last })
}).pipe(Atom.withLabel('block-planning:plan-connection'))

/** The run for the current input. */
export const analysisRunAtom = Atom.make((get) => {
  const { input, reason } = get(calculationInputAtom)
  if (reason) return Effect.succeed<PlanAnalysis | undefined>(undefined)
  return get(planConnectionAtom)
    .ask(input)
    .pipe(
      Stream.runLast,
      Effect.map((reply) => Option.getOrUndefined(reply)?.result),
      Effect.tap((result) => Effect.sync(() => result && get.set(lastAnalysisAtom, result))),
    )
}).pipe(Atom.withLabel('block-planning:analysis-run'))

export const analysisAtom = Atom.make((get): AnalysisState => {
  const { input, reason } = get(calculationInputAtom)
  if (reason) return { status: 'not-ready', reason }
  const run = get(analysisRunAtom)
  if (AsyncResult.isInitial(run) || run.waiting) {
    // A few openings' patches are never held to the whole unit's targets, not even while the unit's are worked out.
    const previous = get(lastAnalysisAtom)
    return { status: 'running', previous: previous?.whole === wholeUnit(input.plan) ? previous : undefined }
  }
  if (AsyncResult.isFailure(run)) {
    const error = AsyncResult.error(run)
    return {
      status: 'failed',
      error:
        error._tag === 'Some' && (error.value instanceof WorkerFailure || error.value instanceof WorkerStopped)
          ? error.value.message
          : 'The patch calculation failed.',
    }
  }
  return { status: 'ready', result: run.value! }
}).pipe(Atom.withLabel('block-planning:analysis'))
