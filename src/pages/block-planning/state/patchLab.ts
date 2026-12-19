import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { noWorker, workerCall, type WorkerStarter, WorkerFailure } from '@/lib/state/worker'
import type { Trial, Comparison } from '../patchLab/compare'

export const labWorkerAtom = Atom.make<WorkerStarter>(noWorker('Patch Lab')).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:lab-worker'),
)

export const labRunAtom = Atom.fn((trial: Trial, get) =>
  Effect.gen(function* () {
    const answer = yield* workerCall<{ result?: Comparison; error?: string }>(get(labWorkerAtom).start, trial)
    if (!answer.result) return yield* new WorkerFailure({ message: answer.error ?? 'The comparison failed.' })
    return answer.result
  }),
).pipe(Atom.withLabel('block-planning:lab-run'))
