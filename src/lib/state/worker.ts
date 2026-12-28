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
 * Starts the worker, posts `message` and succeeds with the first answer's `data`. The call is its
 * own scope: the worker is terminated as soon as it answers, when it fails, and when the call is
 * interrupted (a newer input supersedes it, nobody reads its atom any more, the registry goes). It
 * needs no `Effect.scoped` round it, in a run atom (`Atom.make`) or a function atom.
 */
export const workerCall = <Answer>(
  start: () => WorkerHandle,
  message: unknown,
  options: { transfer?: Transfer[]; startFailure?: string } = {},
): Effect.Effect<Answer, WorkerFailure> =>
  Effect.scoped(
    Effect.acquireRelease(started(start, options.startFailure), (worker) => Effect.sync(() => worker.terminate())).pipe(
      Effect.flatMap((worker) =>
        Effect.callback<Answer, WorkerFailure>((resume) => {
          worker.onmessage = (event) => resume(Effect.succeed(event.data as Answer))
          worker.onerror = (event) =>
            resume(
              Effect.fail(
                new WorkerFailure({ message: event.message || options.startFailure || 'The worker failed.' }),
              ),
            )
          worker.postMessage(message, options.transfer ?? [])
        }),
      ),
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
   * keeps running, as it would for an ask whose page went away, unless `cancel` gives it a message.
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

/** How a `workerConnection` talks to its worker. */
export interface WorkerConnectionOptions<Ask, Reply> {
  /** The ask's id, read from a reply. The worker must echo it on every reply to that ask. */
  idOf: (reply: Reply) => number | undefined
  /** Whether a reply is the ask's last. */
  last: (reply: Reply) => boolean
  /** The error a last reply carries; the ask then fails with `WorkerFailure`. */
  failure?: (reply: Reply) => string | undefined
  /**
   * What is posted for an ask, given its id: `{ ...message, id }` by default, so the worker reads and
   * echoes `id`. A worker whose protocol names it otherwise says so here (AVAST: `runId`).
   */
  post?: (message: Ask, id: number) => unknown
  /**
   * What to post when an ask is interrupted before its last reply (Cancel, a newer run, its atom let
   * go), so the worker can stop the work nobody waits for. Nothing is posted by default: the worker
   * keeps running, as the old forest worker does. AVAST: `(runId) => ({ type: 'cancel', runId })`.
   */
  cancel?: (id: number) => unknown
  /** What a failure to start, or a worker error with no message, says. */
  startFailure?: string
}

/**
 * Makes a connection; nothing starts until the first ask. A tool holds it in a `keepAlive` atom that
 * stops it in its finalizer, so leaving the page stops the worker and every ask still waiting.
 *
 * A worker error outside an answer fails every waiting ask with `WorkerFailure` and drops the
 * worker; the next ask starts another.
 */
export function workerConnection<Ask extends object, Reply>(
  start: () => WorkerHandle,
  options: WorkerConnectionOptions<Ask, Reply>,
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
              const posted = options.post ? options.post(message, id) : { ...message, id }
              connect().postMessage(posted, askOptions.transfer ?? [])
            } catch (error) {
              waiting.delete(id)
              Queue.failCauseUnsafe(queue, Cause.fail(startFailed(error, options.startFailure)))
            }
            return id
          }),
          // Still waiting when the stream goes: nobody wants the rest, so the worker may stop it.
          (id) =>
            Effect.sync(() => {
              if (waiting.delete(id) && options.cancel && worker) worker.postMessage(options.cancel(id))
            }),
        ),
      ),
    stop: (reason = 'Stopped.') => failAll(new WorkerStopped({ message: reason })),
    waiting: () => waiting.size,
  }
}

/**
 * A worker whose error event carries no message reads as `text` (the browser gives none when a
 * worker's script fails to load or it dies). Visual quality's analysis worker: "The analysis worker
 * stopped unexpectedly", as the page said before.
 */
export function withErrorText(worker: WorkerHandle, text: string): WorkerHandle {
  let onerror: WorkerHandle['onerror'] = null
  return {
    postMessage: (message, transfer) => worker.postMessage(message, transfer),
    terminate: () => worker.terminate(),
    get onmessage() {
      return worker.onmessage
    },
    set onmessage(listener) {
      worker.onmessage = listener
    },
    get onerror() {
      return onerror
    },
    set onerror(listener) {
      onerror = listener
      worker.onerror = listener ? (event) => listener({ message: event.message || text }) : null
    },
  }
}

/** A shared worker that works on one ask at a time (`exclusiveAsks`). */
export interface ExclusiveConnection<Ask, Reply> {
  readonly connection: WorkerConnection<Ask, Reply>
  /**
   * Asks alone: a worker still working on an earlier ask is stopped first (that ask fails with
   * `WorkerStopped(reason)`), and an idle one is kept, with what it has read.
   */
  readonly ask: (
    message: Ask,
    options?: { transfer?: Transfer[] },
  ) => Stream.Stream<Reply, WorkerFailure | WorkerStopped>
  /** Whether an ask is unanswered: the worker is working, or was when its ask was interrupted. */
  readonly busy: () => boolean
}

/**
 * One ask at a time over `connection`, for a worker with no safe point to stop work from inside (a
 * sightline loop) and no `cancel`: a newer ask stops a busy worker and keeps an idle one. Each ask
 * takes a token; its last reply, its failure or a stop frees it. An ask interrupted before its last
 * reply (Cancel, its atom let go) leaves the worker busy, because the worker is still working on it:
 * the next ask stops it. Visual quality's forward and reverse runs (`dev-forestry/state/analysis.ts`).
 */
export function exclusiveAsks<Ask extends object, Reply>(
  connection: WorkerConnection<Ask, Reply>,
  options: { readonly last: (reply: Reply) => boolean; readonly reason?: string },
): ExclusiveConnection<Ask, Reply> {
  let busy: number | null = null
  let asks = 0
  return {
    connection,
    busy: () => busy !== null,
    ask: (message, askOptions) =>
      Stream.suspend(() => {
        if (busy !== null) connection.stop(options.reason ?? 'Superseded.')
        const token = ++asks
        busy = token
        const settled = Effect.sync(() => {
          if (busy === token) busy = null
        })
        return connection.ask(message, askOptions).pipe(
          Stream.tap((reply) => (options.last(reply) ? settled : Effect.void)),
          Stream.tapError(() => settled),
        )
      }),
  }
}
