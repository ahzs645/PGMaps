/**
 * The selected parcel's bylaw review as a function atom (`docs/state-atoms.md`, **Workers**). Each
 * parcel owns its worker: a newer ask (another parcel, or Retry) interrupts the older, whose worker
 * is terminated, and so does the page leaving (`useParcelBylaws` owns the run). Portable: the worker
 * is started by `parcelReviewWorkerAtom`, which the browser's bindings (`state/web.ts`) give.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { noWorker, workerCall, WorkerFailure, type WorkerStarter } from '@/lib/state/worker'
import type { ParcelWorkerAsk, ParcelWorkerReply } from '../bylaws/parcelProtocol'

export const parcelReviewWorkerAtom = Atom.make<WorkerStarter>(noWorker('the parcel review')).pipe(
  Atom.keepAlive,
  Atom.withLabel('bcassessment:parcel-review-worker'),
)

/** One ask: the parcel, as the page shows it, and which try this is. */
export interface ParcelReviewAsk {
  id: string
  geometry: ParcelWorkerAsk['geometry']
  pid: string | null
  attempt: number
}

/** A reply, with the ask it answers, so the page shows it only while that parcel and try are shown. */
export interface ParcelReviewAnswer {
  ask: ParcelReviewAsk
  reply: ParcelWorkerReply
}

const COULD_NOT_START = 'This browser could not start the parcel review.'
const COULD_NOT_LOAD = 'The parcel review could not load.'

export const parcelReviewAtom = Atom.fn((ask: ParcelReviewAsk, get) =>
  Effect.gen(function* () {
    const { start } = get(parcelReviewWorkerAtom)
    // Started here so a browser that cannot start it is told apart from a worker that fails.
    const worker = yield* Effect.acquireRelease(
      Effect.try({ try: start, catch: () => new WorkerFailure({ message: COULD_NOT_START }) }),
      (w) => Effect.sync(() => w.terminate()),
    )
    const reply = yield* workerCall<ParcelWorkerReply>(() => worker, { geometry: ask.geometry, pid: ask.pid }).pipe(
      Effect.catch(() => Effect.succeed<ParcelWorkerReply>({ error: COULD_NOT_LOAD })),
    )
    return { ask, reply } satisfies ParcelReviewAnswer
  }).pipe(
    // Its own scope, so the worker is terminated as soon as it answers, as before.
    Effect.scoped,
    Effect.catch((failure) => Effect.succeed<ParcelReviewAnswer>({ ask, reply: { error: failure.message } })),
  ),
).pipe(Atom.withLabel('bcassessment:parcel-review'))
