import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { WorkerFailure, workerCall, type WorkerStarter } from '@/lib/state/worker'
import type { ScanJob, ScanReply } from '../../inventory/stems/scan.worker'
import type { Fits } from '../../inventory/stems/scan'

export const stemWorkerAtom = Atom.make<WorkerStarter>({
  start: () => new Worker(new URL('../../inventory/stems/scan.worker.ts', import.meta.url), { type: 'module' }),
}).pipe(Atom.keepAlive, Atom.withLabel('lidar:stem-worker'))

interface Run {
  owner: object
  job: ScanJob
  previous?: Fits
}
// Owner is the exact inventory object. A rerun may have overlapping local IDs.
// Keep this token in the UI process and send only the scan job to the worker.
const stemRun = (label: string) =>
  toolRuntime
    .fn(({ owner, job, previous }: Run, get) =>
      Effect.gen(function* () {
        const reply = yield* workerCall<ScanReply>(get(stemWorkerAtom).start, job)
        if ('error' in reply) return yield* Effect.fail(new WorkerFailure({ message: reply.error }))
        return { owner, fits: { ...previous, ...reply.fits } }
      }),
    )
    .pipe(Atom.withLabel(label))
export const originalStemsAtom = stemRun('lidar:stem-originals')
export const matchedStemsAtom = stemRun('lidar:stem-matched')

export const propertyStemsAtom = stemRun('lidar:stem-property')
