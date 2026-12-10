/**
 * A worker as an Effect (`docs/state-atoms.md`, **Workers**): started when the effect runs, sent one
 * message, answered once, and terminated when the effect's scope closes, whether it answered, failed
 * or was interrupted because a newer request superseded it.
 *
 * Portable: a `WorkerHandle` is anything shaped like the browser's `Worker` (which is one), so this
 * module names no browser global. The `new Worker(new URL(…))` that makes one is written in the
 * tool's web bindings (`state/web.ts`), where Vite finds it.
 */
import * as Cause from 'effect/Cause'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Queue from 'effect/Queue'
import type * as Scope from 'effect/Scope'
import * as Stream from 'effect/Stream'

/** The worker could not start or reported an error outside its own answer. */
export class WorkerFailure extends Data.TaggedError('WorkerFailure')<{ readonly message: string }> {}

/** A listener checked as a method, so the browser's `(event: MessageEvent) => any` fits it. */
type Listener<E> = { bivarianceHack(event: E): void }['bivarianceHack']

/** What a worker transfers rather than copies (an `ArrayBuffer`, a `MessagePort`…). */
export type Transfer = object

/** A worker as these effects use it. The browser's `Worker` is one; a test's fake is another. */
export interface WorkerHandle {
  postMessage(message: unknown, transfer?: Transfer[]): void
  terminate(): void
  onmessage: Listener<{ readonly data: unknown }> | null
  onerror: Listener<{ readonly message?: string }> | null
}

/** How a tool starts its worker: the value of its worker factory atom. */
export interface WorkerStarter {
  readonly start: () => WorkerHandle
}

/**
 * A factory that refuses, for a worker factory atom's default in a portable module: the tool's web
 * bindings give the real one through `ToolState`'s initial values, a test its fake.
 */
export const noWorker = (what: string): WorkerStarter => ({
  start: () => {
    throw Error(`No worker was given for ${what}.`)
  },
})

const startFailed = (error: unknown, startFailure?: string) =>
  new WorkerFailure({
    message: startFailure ?? (error instanceof Error ? error.message : 'The worker could not start.'),
  })

const started = (start: () => WorkerHandle, startFailure?: string) =>
  Effect.try({ try: start, catch: (error) => startFailed(error, startFailure) })

/**
 * Starts the worker, posts `message` and succeeds with the first answer's `data`. The worker is
 * terminated when the surrounding scope closes: in an atom, when its inputs change or nobody reads
 * it any more; elsewhere, wrap the call in `Effect.scoped`.
 */
export const workerCall = <Answer>(
  start: () => WorkerHandle,
  message: unknown,
  options: { transfer?: Transfer[]; startFailure?: string } = {},
): Effect.Effect<Answer, WorkerFailure, Scope.Scope> =>
  Effect.acquireRelease(started(start, options.startFailure), (worker) => Effect.sync(() => worker.terminate())).pipe(
    Effect.flatMap((worker) =>
      Effect.callback<Answer, WorkerFailure>((resume) => {
        worker.onmessage = (event) => resume(Effect.succeed(event.data as Answer))
        worker.onerror = (event) =>
          resume(
            Effect.fail(new WorkerFailure({ message: event.message || options.startFailure || 'The worker failed.' })),
          )
        worker.postMessage(message, options.transfer ?? [])
      }),
    ),
  )

/**
 * A worker that answers more than once (progress, then a result) as a stream of its replies. The
 * stream ends after the reply `last` accepts, and the worker is terminated when the stream ends,
 * fails or is interrupted.
 */
export const workerReplies = <Reply>(
  start: () => WorkerHandle,
  message: unknown,
  options: { last: (reply: Reply) => boolean; transfer?: Transfer[]; startFailure?: string },
): Stream.Stream<Reply, WorkerFailure> =>
  Stream.callback<Reply, WorkerFailure>((queue) =>
    Effect.acquireRelease(started(start, options.startFailure), (worker) => Effect.sync(() => worker.terminate())).pipe(
      Effect.map((worker) => {
        worker.onmessage = (event) => {
          const reply = event.data as Reply
          Queue.offerUnsafe(queue, reply)
          if (options.last(reply)) Queue.endUnsafe(queue)
        }
        worker.onerror = (event) =>
          Queue.failCauseUnsafe(
            queue,
            Cause.fail(new WorkerFailure({ message: event.message || options.startFailure || 'The worker failed.' })),
          )
        worker.postMessage(message, options.transfer ?? [])
      }),
    ),
  )

/** The worker was stopped (Cancel, or its registry went) while this ask waited. */
export class WorkerStopped extends Data.TaggedError('WorkerStopped')<{ readonly message: string }> {}

/**
 * A long-lived worker many asks share (`docs/state-atoms.md`, **Workers**): the worker keeps what it
 * has read between asks, each ask carries an id its replies repeat, and a stop ends them all.
 */
export interface WorkerConnection<Ask, Reply> {
  /**
   * The replies to one ask, to its last, as a stream. The worker is started by the first ask and
   * kept for the next. Interrupting the stream drops this ask's replies and nothing else: the worker
   * keeps running, as it would for an ask whose page went away.
   */
  readonly ask: (
    message: Ask,
    options?: { transfer?: Transfer[] },
  ) => Stream.Stream<Reply, WorkerFailure | WorkerStopped>
  /** Terminates the worker and fails every waiting ask with `WorkerStopped(reason)`. The next ask starts another. */
  readonly stop: (reason?: string) => void
  /** How many asks are waiting. */
  readonly waiting: () => number
}

interface Waiting<Reply> {
  readonly reply: (reply: Reply) => void
  readonly fail: (error: WorkerFailure | WorkerStopped) => void
}

/**
 * Makes a connection; nothing starts until the first ask. A tool holds it in a `keepAlive` atom that
 * stops it in its finalizer, so leaving the page stops the worker and every ask still waiting.
 *
 * `idOf` reads the ask's id from a reply, `last` says which reply ends the ask, and `failure` reads
 * the error a last reply carries. A worker error outside an answer fails every waiting ask with
 * `WorkerFailure` and drops the worker; the next ask starts another.
 */
export function workerConnection<Ask extends object, Reply>(
  start: () => WorkerHandle,
  options: {
    idOf: (reply: Reply) => number | undefined
    last: (reply: Reply) => boolean
    failure?: (reply: Reply) => string | undefined
    startFailure?: string
  },
): WorkerConnection<Ask, Reply> {
  let worker: WorkerHandle | null = null
  let nextId = 1
  const waiting = new Map<number, Waiting<Reply>>()

  const failAll = (error: WorkerFailure | WorkerStopped) => {
    worker?.terminate()
    worker = null
    const asks = [...waiting.values()]
    waiting.clear()
    for (const ask of asks) ask.fail(error)
  }

  const connect = (): WorkerHandle => {
    if (worker) return worker
    const w = start()
    w.onmessage = (event) => {
      const reply = event.data as Reply
      const id = options.idOf(reply)
      const ask = id === undefined ? undefined : waiting.get(id)
      if (!ask || id === undefined) return
      if (options.last(reply)) waiting.delete(id)
      ask.reply(reply)
    }
    w.onerror = (event) =>
      failAll(new WorkerFailure({ message: event.message || options.startFailure || 'The worker failed.' }))
    worker = w
    return w
  }

  return {
    ask: (message, askOptions = {}) =>
      Stream.callback<Reply, WorkerFailure | WorkerStopped>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const id = nextId++
            waiting.set(id, {
              reply: (reply) => {
                const failed = options.failure?.(reply)
                if (failed) return void Queue.failCauseUnsafe(queue, Cause.fail(new WorkerFailure({ message: failed })))
                Queue.offerUnsafe(queue, reply)
                if (options.last(reply)) Queue.endUnsafe(queue)
              },
              fail: (error) => void Queue.failCauseUnsafe(queue, Cause.fail(error)),
            })
            try {
              connect().postMessage({ ...message, id }, askOptions.transfer ?? [])
            } catch (error) {
              waiting.delete(id)
              Queue.failCauseUnsafe(queue, Cause.fail(startFailed(error, options.startFailure)))
            }
            return id
          }),
          (id) => Effect.sync(() => void waiting.delete(id)),
        ),
      ),
    stop: (reason = 'Stopped.') => failAll(new WorkerStopped({ message: reason })),
    waiting: () => waiting.size,
  }
}
