import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import type { Pixels } from '@/lib/photoMatching/skylineFit'
import type { FrameSize } from '@/lib/photoMatching/surfaceProjection'
import { capabilityAtom, refusing } from '@/lib/state/capability'
import { afterQuiet } from '@/lib/state/quiet'
import { readFailure } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { LocalFiles, type LocalFile } from '@/lib/state/services'
import { exclusiveAsks, noWorker, workerConnection, type WorkerStarter } from '@/lib/state/worker'
import type { TerrainRequest, TerrainResponse } from '../matching/terrain'
import { readTripCameras, type FrameCamera } from '../matching/camera'

/** Session-only, scoped to a linked file. No pictures or filenames in a saved trip. */
export type KeptCamera = FrameCamera & { src: string }
export const keptCamerasAtom = Atom.make<readonly KeptCamera[]>([]).pipe(
  Atom.keepAlive,
  Atom.withLabel('michael:kept-cameras'),
)

export type FrameRead = { src: string; time: number; width: number }
type FrameReader = {
  read: (request: FrameRead, signal: AbortSignal) => Promise<Pixels>
  decode: (buffer: ArrayBuffer) => string
}

export const frameReaderAtom = capabilityAtom<FrameReader>('michael:frame-reader', {
  read: refusing('No video reader available.'),
  decode: () => {
    throw Error('No camera reader available.')
  },
})

export const frameWorkerAtom = Atom.make<WorkerStarter>(noWorker('the film comparison')).pipe(
  Atom.keepAlive,
  Atom.withLabel('michael:terrain-worker'),
)

// A picture-in-picture preview and the full-size matching panel have
// independent lifetimes when the player opens or closes a dialog.
const frameRead = (label: string) =>
  toolRuntime
    .fn((request: FrameRead, get) => {
      const { read } = get(frameReaderAtom)
      return afterQuiet(
        60,
        Effect.tryPromise({ try: (signal) => read(request, signal), catch: readFailure }).pipe(
          Effect.map((pixels) => ({ request, pixels })),
        ),
      )
    })
    .pipe(Atom.keepAlive, Atom.withLabel(label))
export const videoFrameAtom = frameRead('michael:video-frame')
export const replayFrameAtom = frameRead('michael:replay-still')

export const loadedCamerasAtom = toolRuntime
  .fn(({ file, size }: { file: LocalFile; size: FrameSize }, get) => {
    const { decode } = get(frameReaderAtom)
    return Effect.gen(function* () {
      const files = yield* LocalFiles
      const buffer = yield* files.bytes(file)
      return yield* Effect.try({ try: () => readTripCameras(decode(buffer), size), catch: readFailure })
    })
  })
  .pipe(Atom.keepAlive, Atom.withLabel('michael:load-cameras'))

type Request<K extends TerrainRequest['kind']> = Omit<Extract<TerrainRequest, { kind: K }>, 'id'>
type Ask = Request<'view'> | Request<'search'> | Request<'landmarks'>

/** One worker while comparing, retaining the local elevation grid between
 * camera moves. Replace a busy worker only after the controls settle. */
export const comparisonRuns = Atom.family(({ data, fine }: { data: Uint8ClampedArray; fine?: Uint16Array }) => {
  const channelAtom = Atom.make((get) => {
    const { start } = get(frameWorkerAtom)
    const connection = workerConnection<Ask, TerrainResponse>(
      () => {
        const worker = start()
        worker.postMessage({ kind: 'grid', data, fine } satisfies TerrainRequest)
        return worker
      },
      {
        idOf: (reply) => reply.id,
        last: () => true,
        failure: (reply) => (reply.kind === 'error' ? reply.message : undefined),
        startFailure: 'Terrain preview unavailable. Try reopening the frame.',
      },
    )
    get.addFinalizer(() => connection.stop())
    return exclusiveAsks(connection, { last: () => true })
  }).pipe(Atom.withLabel('michael:terrain-connection'))
  const viewAtom = toolRuntime
    .fn((request: Extract<Ask, { kind: 'view' }>, get) =>
      afterQuiet(
        55,
        get(channelAtom)
          .ask(request)
          .pipe(
            Stream.filter((reply) => reply.kind === 'view'),
            Stream.map((reply) => ({ ...reply, pose: request.pose })),
            Stream.runLast,
            Effect.flatMap((value) => Effect.fromOption(value)),
          ),
      ),
    )
    .pipe(Atom.keepAlive, Atom.withLabel('michael:terrain-view'))
  const searchAtom = Atom.fn((request: Request<'search'> | Request<'landmarks'>, get) =>
    get(channelAtom)
      .ask(request)
      .pipe(
        Stream.filter((reply) => reply.kind === 'search' || reply.kind === 'landmarks'),
        Stream.map((reply) => ({ ...reply, pose: request.pose })),
      ),
  ).pipe(Atom.keepAlive, Atom.withLabel('michael:terrain-search'))
  return { viewAtom, searchAtom, channelAtom }
})
