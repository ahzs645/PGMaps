/**
 * Part 3's VRI fill, as atoms: DataBC's VRI read round the blocks (three requests at a time, the
 * `fetch` from the `Fetch` service), then the worker's intersection with each block, gathered in
 * `vriStoreAtom`'s object as it arrives. A newer fill, Reset or the page going stops the reads and
 * cancels the worker's run; the worker is kept for the next. Portable: the worker comes from
 * `state/web.ts`.
 */
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import * as Queue from 'effect/Queue'
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch, type FetchFn } from '@/lib/state/services'
import { noWorker, workerConnection, type WorkerStarter } from '@/lib/state/worker'
import { clusterBoxes } from '../geometry'
import type { BBox, Candidate, Piece } from '../types'
import { vriFeaturesFromGeoJson, vriQueryUrl, VRI_PAGE_SIZE, type VriFeature, type VriPiece } from '../vriFill'
import { isLastAvastReply, type AvastAsk, type AvastWorkerResponse } from '../workerProtocol'

export type VriFillState = {
  status: 'idle' | 'fetching' | 'intersecting' | 'done' | 'error'
  message: string
  error: string | null
  done: number
  total: number
  featureCount: number
  projectedDate: string | null
  /** The AVAST run this fill was computed against. */
  runSignature: string | null
}

export const INITIAL_VRI: VriFillState = {
  status: 'idle',
  message: '',
  error: null,
  done: 0,
  total: 0,
  featureCount: 0,
  projectedDate: null,
  runSignature: null,
}

export type VriStore = { pieces: VriPiece[]; byFid: Map<number, VriFeature> }

/** Blocks closer than this share one VRI request. */
const CLUSTER_PADDING_METRES = 30
const CONCURRENCY = 3

/** Every VRI stand in `box`, page by page. */
export async function fetchVriBox(fetch: FetchFn, box: BBox, signal: AbortSignal): Promise<VriFeature[]> {
  const out: VriFeature[] = []
  for (let start = 0; ; start += VRI_PAGE_SIZE) {
    const response = await fetch(vriQueryUrl(box, start), { signal })
    if (!response.ok) throw new Error(`DataBC VRI returned ${response.status}`)
    const page = (await response.json()) as GeoJSON.FeatureCollection & { numberMatched?: number }
    out.push(...vriFeaturesFromGeoJson(page))
    if (page.features.length < VRI_PAGE_SIZE) return out
  }
}

/** How the fill's worker is started (the AVAST worker): the browser's from `state/web.ts`. */
export const vriWorkerAtom = Atom.make<WorkerStarter>(noWorker('the VRI fill')).pipe(
  Atom.keepAlive,
  Atom.withLabel('avast:vri-worker'),
)

export const vriSessionAtom = Atom.make((get) => {
  const session = workerConnection<AvastAsk, AvastWorkerResponse>(get(vriWorkerAtom).start, {
    idOf: (reply) => reply.runId,
    last: isLastAvastReply,
    post: (ask, runId) => ({ ...ask, runId }),
    // A run its page no longer waits for (Cancel, a newer run) is stopped in the worker, which is kept.
    cancel: (runId) => ({ type: 'cancel', runId }),
    startFailure: 'The VRI worker failed.',
  })
  get.addFinalizer(() => session.stop())
  return session
}).pipe(Atom.keepAlive, Atom.withLabel('avast:vri-session'))

/** The last fill's pieces and stands, gathered as it goes; a new object for each fill. */
export const vriStoreAtom = Atom.make<VriStore>({ pieces: [], byFid: new Map() }).pipe(
  Atom.keepAlive,
  Atom.withLabel('avast:vri-store'),
)

/** What the panel shows when no fill is going. */
export const vriRestingAtom = Atom.make<VriFillState>(INITIAL_VRI).pipe(
  Atom.keepAlive,
  Atom.withLabel('avast:vri-resting'),
)

export interface VriAsk {
  candidates: Candidate[]
  avastPieces: Piece[]
  runSignature: string
  minPieceHa: number
}

class FillCancelled {
  readonly _tag = 'FillCancelled'
}

export const vriFillAtom = toolRuntime
  .fn((ask: VriAsk, get) => {
    const session = get(vriSessionAtom)
    const store: VriStore = { pieces: [], byFid: new Map() }
    get.set(vriStoreAtom, store)
    const { candidates, avastPieces, runSignature, minPieceHa } = ask
    const boxes = clusterBoxes(
      candidates.map((candidate) => candidate.bbox),
      CLUSTER_PADDING_METRES,
    )
    return Stream.callback<VriFillState, never, Fetch>((queue) =>
      Effect.gen(function* () {
        const { fetch } = yield* Fetch
        let state: VriFillState = {
          ...INITIAL_VRI,
          status: 'fetching',
          runSignature,
          total: boxes.length,
          message: `Fetching VRI from DataBC for ${boxes.length} area${boxes.length === 1 ? '' : 's'}…`,
        }
        const emit = (patch: Partial<VriFillState>) => {
          state = { ...state, ...patch }
          Queue.offerUnsafe(queue, state)
        }
        emit({})
        const run = Effect.gen(function* () {
          const byFid = new Map<number, VriFeature>()
          yield* Effect.tryPromise({
            try: async (signal) => {
              let next = 0
              let fetched = 0
              await Promise.all(
                Array.from({ length: Math.min(CONCURRENCY, boxes.length) }, async () => {
                  while (next < boxes.length) {
                    const box = boxes[next++]
                    for (const feature of await fetchVriBox(fetch, box, signal)) byFid.set(feature.fid, feature)
                    fetched += 1
                    if (!signal.aborted) emit({ done: fetched, featureCount: byFid.size })
                  }
                }),
              )
            },
            catch: (cause) => cause,
          })
          const features = [...byFid.values()]
          const dates = [...new Set(features.map((feature) => feature.projectedDate).filter(Boolean))].sort()
          store.byFid = byFid
          emit({
            status: 'intersecting',
            done: 0,
            total: candidates.length,
            featureCount: features.length,
            projectedDate: dates[dates.length - 1] ?? null,
            message: `Intersecting ${features.length.toLocaleString('en-CA')} VRI polygons with the blocks…`,
          })
          yield* session.ask({ type: 'vri', candidates, avastPieces, vri: features, minPieceHa }).pipe(
            Stream.runForEach((reply): Effect.Effect<void, Error | FillCancelled> => {
              if (reply.type === 'vri-candidate') {
                store.pieces.push(...reply.pieces)
                emit({ done: reply.index + 1 })
                return Effect.void
              }
              if (reply.type === 'cancelled') return Effect.fail(new FillCancelled())
              if (reply.type === 'error') return Effect.fail(Error(reply.message))
              return Effect.void
            }),
          )
          emit({ status: 'done', message: '' })
        })
        yield* run.pipe(
          Effect.catchCause((cause) =>
            Effect.sync(() => {
              const error = Cause.squash(cause)
              if (error instanceof FillCancelled) emit({ status: 'idle', error: null })
              else emit({ status: 'error', error: error instanceof Error ? error.message : String(error) })
            }),
          ),
          Effect.andThen(Effect.sync(() => Queue.endUnsafe(queue))),
          Effect.forkScoped,
        )
      }),
    )
  })
  .pipe(Atom.withLabel('avast:vri-fill'))
