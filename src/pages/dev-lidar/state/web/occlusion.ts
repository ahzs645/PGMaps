import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { WorkerFailure, workerCall, type WorkerStarter } from '@/lib/state/worker'
import { examplePlot, type Request, type Reply } from '../../occlusion/plot'

export const occlusionWorkerAtom = Atom.make<WorkerStarter>({
  start: () => new Worker(new URL('../../occlusion/occlusion.worker.ts', import.meta.url), { type: 'module' }),
}).pipe(Atom.keepAlive, Atom.withLabel('lidar:occlusion-worker'))

// Retain the chosen File and settings for this visit. The much larger result is
// only mounted while the workspace is visible. Never store point data on disk.
export const occlusionInputAtom = Atom.make<Request>(examplePlot).pipe(
  Atom.withEquality((a: Request, b: Request) => a.file === b.file && a.size === b.size && a.seconds === b.seconds),
  Atom.keepAlive,
  Atom.withLabel('lidar:occlusion-input'),
)

export const occlusionReadAtom = toolRuntime
  .atom((get) => {
    const ask = get(occlusionInputAtom)
    const start = get(occlusionWorkerAtom).start
    return Effect.gen(function* () {
      const reply = yield* workerCall<Reply>(start, ask)
      if ('error' in reply) return yield* Effect.fail(new WorkerFailure({ message: reply.error }))
      return reply.plot
    })
  })
  .pipe(Atom.withLabel('lidar:occlusion'))
