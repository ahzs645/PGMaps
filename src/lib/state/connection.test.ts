import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Stream from 'effect/Stream'
import { describe, expect, it } from 'vitest'
import { workerConnection, type WorkerHandle } from './worker'

type Ask = { kind: string; id?: number }
type Reply = { id: number; progress?: string; answer?: string; error?: string }

/** A fake worker that records what it is sent and lets the test answer by id. */
function fakeWorkers() {
  const made: { handle: WorkerHandle; sent: Ask[]; terminated: boolean }[] = []
  const start = (): WorkerHandle => {
    const entry = { sent: [] as Ask[], terminated: false } as (typeof made)[number]
    entry.handle = {
      onmessage: null,
      onerror: null,
      postMessage: (message) => void entry.sent.push(message as Ask),
      terminate: () => {
        entry.terminated = true
      },
    }
    made.push(entry)
    return entry.handle
  }
  const reply = (data: Reply, worker = made.at(-1)!) => worker.handle.onmessage?.({ data })
  return { made, start, reply }
}

const connect = (start: () => WorkerHandle) =>
  workerConnection<Ask, Reply>(start, {
    idOf: (reply) => reply.id,
    last: (reply) => !reply.progress,
    failure: (reply) => reply.error,
    startFailure: 'Could not start.',
  })

const collect = (stream: Stream.Stream<Reply, unknown>) => Effect.runFork(Stream.runCollect(stream))
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('a shared worker connection', () => {
  it('starts nothing until asked, then one worker for every ask', async () => {
    const w = fakeWorkers()
    const connection = connect(w.start)
    expect(w.made).toHaveLength(0)
    const a = collect(connection.ask({ kind: 'a' }))
    const b = collect(connection.ask({ kind: 'b' }))
    await tick()
    expect(w.made).toHaveLength(1)
    expect(w.made[0].sent).toEqual([
      { kind: 'a', id: 1 },
      { kind: 'b', id: 2 },
    ])
    // Replies are told apart by id, in any order, with progress before each last.
    w.reply({ id: 2, progress: 'b going' })
    w.reply({ id: 1, answer: 'A' })
    w.reply({ id: 2, answer: 'B' })
    expect(await Effect.runPromise(Fiber.join(a))).toEqual([{ id: 1, answer: 'A' }])
    expect(await Effect.runPromise(Fiber.join(b))).toEqual([
      { id: 2, progress: 'b going' },
      { id: 2, answer: 'B' },
    ])
    expect(connection.waiting()).toBe(0)
    expect(w.made[0].terminated).toBe(false)
  })

  it('fails an ask whose last reply carries an error, and only that ask', async () => {
    const w = fakeWorkers()
    const connection = connect(w.start)
    const a = collect(connection.ask({ kind: 'a' }))
    const b = collect(connection.ask({ kind: 'b' }))
    await tick()
    w.reply({ id: 1, error: 'No stands.' })
    w.reply({ id: 2, answer: 'B' })
    const failed = await Effect.runPromise(Effect.flip(Fiber.join(a)))
    expect(failed).toMatchObject({ _tag: 'WorkerFailure', message: 'No stands.' })
    expect(await Effect.runPromise(Fiber.join(b))).toEqual([{ id: 2, answer: 'B' }])
  })

  it('stops: the worker is terminated, every waiting ask fails, the next ask starts another', async () => {
    const w = fakeWorkers()
    const connection = connect(w.start)
    const a = collect(connection.ask({ kind: 'a' }))
    const b = collect(connection.ask({ kind: 'b' }))
    await tick()
    connection.stop()
    expect(w.made[0].terminated).toBe(true)
    for (const fiber of [a, b])
      expect(await Effect.runPromise(Effect.flip(Fiber.join(fiber)))).toMatchObject({
        _tag: 'WorkerStopped',
        message: 'Stopped.',
      })
    const c = collect(connection.ask({ kind: 'c' }))
    await tick()
    expect(w.made).toHaveLength(2)
    w.reply({ id: 3, answer: 'C' })
    expect(await Effect.runPromise(Fiber.join(c))).toEqual([{ id: 3, answer: 'C' }])
  })

  it('fails every waiting ask when the worker errors, and starts again on the next ask', async () => {
    const w = fakeWorkers()
    const connection = connect(w.start)
    const a = collect(connection.ask({ kind: 'a' }))
    await tick()
    w.made[0].handle.onerror?.({ message: '' })
    expect(await Effect.runPromise(Effect.flip(Fiber.join(a)))).toMatchObject({
      _tag: 'WorkerFailure',
      message: 'Could not start.',
    })
    expect(w.made[0].terminated).toBe(true)
    collect(connection.ask({ kind: 'b' }))
    await tick()
    expect(w.made).toHaveLength(2)
  })

  it('drops an interrupted ask’s replies and keeps the worker for the others', async () => {
    const w = fakeWorkers()
    const connection = connect(w.start)
    const a = collect(connection.ask({ kind: 'a' }))
    const b = collect(connection.ask({ kind: 'b' }))
    await tick()
    await Effect.runPromise(Fiber.interrupt(a))
    expect(connection.waiting()).toBe(1)
    w.reply({ id: 1, answer: 'late' })
    w.reply({ id: 2, answer: 'B' })
    expect(await Effect.runPromise(Fiber.join(b))).toEqual([{ id: 2, answer: 'B' }])
    expect(w.made[0].terminated).toBe(false)
  })

  it('fails an ask when the worker cannot start', async () => {
    const connection = connect(() => {
      throw Error('No workers here.')
    })
    const failed = await Effect.runPromise(Effect.flip(Stream.runCollect(connection.ask({ kind: 'a' }))))
    expect(failed).toMatchObject({ _tag: 'WorkerFailure', message: 'Could not start.' })
    expect(connection.waiting()).toBe(0)
  })

  it('posts an ask with its id under the worker’s own name, and a cancel when an ask is interrupted', async () => {
    const w = fakeWorkers()
    const connection = workerConnection<Ask, Reply>(w.start, {
      idOf: (reply) => reply.id,
      last: (reply) => !reply.progress,
      post: (ask, runId) => ({ ...ask, runId }),
      cancel: (runId) => ({ kind: 'cancel', runId }),
    })
    const a = collect(connection.ask({ kind: 'a' }))
    const b = collect(connection.ask({ kind: 'b' }))
    await tick()
    expect(w.made[0].sent).toEqual([
      { kind: 'a', runId: 1 },
      { kind: 'b', runId: 2 },
    ])
    // B answered: its end posts nothing. A interrupted while waiting: the worker is told, and kept.
    w.reply({ id: 2, answer: 'B' })
    expect(await Effect.runPromise(Fiber.join(b))).toEqual([{ id: 2, answer: 'B' }])
    await Effect.runPromise(Fiber.interrupt(a))
    expect(w.made[0].sent.slice(2)).toEqual([{ kind: 'cancel', runId: 1 }])
    expect(w.made[0].terminated).toBe(false)
    // A stop fails what waits and posts no cancel.
    const c = collect(connection.ask({ kind: 'c' }))
    await tick()
    connection.stop()
    await Effect.runPromise(Fiber.await(c))
    expect(w.made[0].sent.slice(3)).toEqual([{ kind: 'c', runId: 3 }])
  })
})
