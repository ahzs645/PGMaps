/**
 * The AVAST worker as these atoms use it: one worker kept between runs (it keeps its decoded DEM
 * tiles), each run an ask with an id its replies repeat, and a run that is interrupted before its
 * last reply (Cancel, a newer run, the page going) posts `{ type: 'cancel', runId }` so the worker
 * stops the work nobody waits for, as the page's Cancel did. `stop` terminates the worker.
 *
 * It is `workerConnection` (`src/lib/state/worker.ts`) with a cancel message on interruption, which
 * that shape does not give; kept here until the shared one can (`docs/state-atoms.md`, **Workers**).
 * Portable.
 */
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import * as Queue from 'effect/Queue'
import * as Stream from 'effect/Stream'
import { WorkerFailure, type WorkerHandle } from '@/lib/state/worker'

export interface WorkerSession<Reply> {
  /** The replies to one run, to its last. `message` is given the run's id. */
  readonly ask: (message: (runId: number) => object) => Stream.Stream<Reply, WorkerFailure>
  /** Terminates the worker; the next ask starts another. */
  readonly stop: () => void
}

export function workerSession<Reply>(
  start: () => WorkerHandle,
  options: { idOf: (reply: Reply) => number; last: (reply: Reply) => boolean; failure: string },
): WorkerSession<Reply> {
  let worker: WorkerHandle | null = null
  let nextId = 1
  const waiting = new Map<number, Queue.Queue<Reply, WorkerFailure | Cause.Done>>()

  const failAll = (message: string) => {
    worker?.terminate()
    worker = null
    const queues = [...waiting.values()]
    waiting.clear()
    for (const queue of queues) Queue.failCauseUnsafe(queue, Cause.fail(new WorkerFailure({ message })))
  }

  const connect = (): WorkerHandle => {
    if (worker) return worker
    const w = start()
    w.onmessage = (event) => {
      const reply = event.data as Reply
      const queue = waiting.get(options.idOf(reply))
      if (!queue) return
      Queue.offerUnsafe(queue, reply)
      if (options.last(reply)) {
        waiting.delete(options.idOf(reply))
        Queue.endUnsafe(queue)
      }
    }
    w.onerror = (event) => failAll(event.message || options.failure)
    worker = w
    return w
  }

  return {
    ask: (message) =>
      Stream.callback<Reply, WorkerFailure>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const id = nextId++
            waiting.set(id, queue)
            try {
              connect().postMessage(message(id))
            } catch (error) {
              waiting.delete(id)
              Queue.failCauseUnsafe(
                queue,
                Cause.fail(new WorkerFailure({ message: error instanceof Error ? error.message : options.failure })),
              )
            }
            return id
          }),
          // Still waiting when the stream goes: nobody wants the rest, so the worker may stop it.
          (id) =>
            Effect.sync(() => {
              if (waiting.delete(id)) worker?.postMessage({ type: 'cancel', runId: id })
            }),
        ),
      ),
    stop: () => failAll('Stopped.'),
  }
}
