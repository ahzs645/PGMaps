import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { noWorker, workerCall, type WorkerStarter, WorkerFailure } from '@/lib/state/worker'
import type { Trial, Comparison } from '../patchMethods/compare'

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
