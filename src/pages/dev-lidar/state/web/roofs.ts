import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { downloadBlob } from '@/lib/download'
import { saveFileAs } from '@/lib/saveFile'
import { sha256Hex } from '@/lib/sha256'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch, type FetchFn } from '@/lib/state/services'
import { workerCall, type WorkerStarter } from '@/lib/state/worker'
import type { RoofOutput, RoofReply, RoofRequest } from '../../buildings/roofRequest'
import { limitedRead, LidarReadFailure } from '../reads'

export const roofWorkerAtom = Atom.make<WorkerStarter>({
  start: () => new Worker(new URL('../../buildings/roofExport.worker.ts', import.meta.url), { type: 'module' }),
}).pipe(Atom.keepAlive, Atom.withLabel('lidar:roof-worker'))

interface RoofAsk {
  url: string
  request: RoofRequest
}
const problem = (error: unknown) =>
  new LidarReadFailure({ message: error instanceof Error ? error.message : 'Unable to build the requested model.' })

/** Fetch only after an explicit request. Check the exact bytes before transferring ownership to the worker. */
function prepare({ url, request }: RoofAsk, fetch: FetchFn, worker: WorkerStarter) {
  return Effect.gen(function* () {
    const bytes = yield* limitedRead(
      async (signal) => {
        const response = await fetch(url, { signal })
        if (!response.ok) throw Error('The Roofer CityJSON sequence is unavailable.')
        const buffer = await response.arrayBuffer()
        if ((await sha256Hex(buffer)) !== request.sequence)
          throw Error('The CityJSON checksum does not match these roof models. Reload to get a consistent set.')
        return buffer
      },
      { timeoutMs: 30000, timedOut: 'CityJSON download timed out.', failed: (e) => problem(e).message },
    )
    const result = yield* workerCall<RoofReply>(worker.start, { ...request, bytes }, { transfer: [bytes] })
    if ('error' in result) return yield* Effect.fail(problem(Error(result.error)))
    return result
  })
}

export const GLB_TYPE = { mime: 'model/gltf-binary', extension: 'glb', description: 'Binary glTF model' }
export const ZIP_TYPE = { mime: 'application/zip', extension: 'zip', description: '3D Tiles 1.1 archive' }
export const roofZipName = 'PGMaps-roof-candidates-3d-tiles.zip'

export const roofGlbAtom = toolRuntime
  .fn((ask: RoofAsk & { saveAs: boolean }, get) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const name = 'PGMaps-' + (ask.request.selected ?? 'roof-candidates') + '.glb'
      const content = prepare(ask, fetch, get(roofWorkerAtom)).pipe(
        Effect.flatMap((output) =>
          output.kind === 'glb'
            ? Effect.succeed(new Blob([output.bytes as BlobPart], { type: GLB_TYPE.mime }))
            : Effect.fail(problem(Error('Expected a GLB model.'))),
        ),
      )
      if (ask.saveAs) {
        // Open the picker while the click is active. A cancellation never reads the CityJSON.
        return yield* Effect.tryPromise({
          try: (signal) =>
            saveFileAs({ suggestedName: name, type: GLB_TYPE, content: () => Effect.runPromise(content, { signal }) }),
          catch: problem,
        })
      }
      const blob = yield* content
      yield* Effect.try({ try: () => downloadBlob(blob, name), catch: problem })
      return { outcome: 'downloaded' as const, fileName: name }
    }),
  )
  .pipe(Atom.withLabel('lidar:roof-glb'))

export type RoofTiles = Extract<RoofOutput, { kind: 'tiles' }>
export const roofTilesAtom = toolRuntime
  .fn((ask: RoofAsk, get) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const output = yield* prepare(ask, fetch, get(roofWorkerAtom))
      if (output.kind !== 'tiles') return yield* Effect.fail(problem(Error('Expected a 3D Tiles archive.')))
      return output
    }),
  )
  .pipe(Atom.withLabel('lidar:roof-tiles'))

export const roofTilesVisibleAtom = Atom.make(false).pipe(Atom.keepAlive, Atom.withLabel('lidar:roof-tiles-visible'))
export const roofTileStatusAtom = Atom.make<{ loaded: number; error?: string }>({ loaded: 0 }).pipe(
  Atom.keepAlive,
  Atom.withLabel('lidar:roof-tile-status'),
)
