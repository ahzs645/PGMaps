import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { noWorker, workerCall, type WorkerStarter, WorkerFailure } from '@/lib/state/worker'
import type { Trial, Comparison } from '../patchMethods/compare'
import type { EvolutionInput, Evolution } from '../patchMethods/evolution'
import { calculationInputAtom } from './analysis'
import type { Plan } from '../plan'
import type { Shown } from './shown'

type AnnualSource = { plan: Plan; shown: Shown }

/** A map-year change leaves a full timeline current. */
export const evolutionSourceAtom = Atom.make((get) => get(calculationInputAtom).input).pipe(
  Atom.withEquality(
    (a: AnnualSource, b: AnnualSource) =>
      a.plan.area === b.plan.area &&
      a.plan.blocks === b.plan.blocks &&
      a.plan.schedules === b.plan.schedules &&
      a.plan.baseline === b.plan.baseline &&
      a.shown.schedule === b.shown.schedule,
  ),
  Atom.withLabel('block-planning:evolution-source'),
)

export const methodWorkerAtom = Atom.make<WorkerStarter>(noWorker('Patch methods')).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:method-worker'),
)

export const methodRunAtom = Atom.fn((trial: Trial, get) =>
  Effect.gen(function* () {
    const answer = yield* workerCall<{ result?: Comparison; error?: string }>(get(methodWorkerAtom).start, trial)
    if (!answer.result) return yield* new WorkerFailure({ message: answer.error ?? 'The comparison failed.' })
    return { trial, result: answer.result }
  }),
).pipe(Atom.withLabel('block-planning:method-run'))

export const evolutionRunAtom = Atom.fn((input: EvolutionInput, get) =>
  Effect.gen(function* () {
    const answer = yield* workerCall<{ result?: Evolution; error?: string }>(get(methodWorkerAtom).start, {
      evolution: input,
    })
    if (!answer.result) return yield* new WorkerFailure({ message: answer.error ?? 'The annual calculation failed.' })
    return { input, result: answer.result }
  }),
).pipe(Atom.withLabel('block-planning:patch-evolution'))
