import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import { workerReplies, type WorkerStarter } from '@/lib/state/worker'
import type { TerrainReply, TerrainRequest } from '../../terrain/terrain.worker'

export const terrainWorkerAtom = Atom.make<WorkerStarter>({
  start: () => new Worker(new URL('../../terrain/terrain.worker.ts', import.meta.url), { type: 'module' }),
}).pipe(Atom.keepAlive, Atom.withLabel('lidar:terrain-worker'))

export const terrainRunAtom = Atom.fn((request: TerrainRequest, get) => {
  const replies = workerReplies<TerrainReply>(get(terrainWorkerAtom).start, request, {
    last: (reply) => reply.type !== 'progress',
  }).pipe(
    Stream.catchTag('WorkerFailure', (failure) =>
      Stream.succeed<TerrainReply>({ type: 'error', message: failure.message }),
    ),
  )
  return Stream.concat(Stream.succeed<TerrainReply>({ type: 'progress', stage: 'Starting Whitebox' }), replies)
}).pipe(Atom.withLabel('lidar:terrain-run'))
