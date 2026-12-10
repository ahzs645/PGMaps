import * as Effect from 'effect/Effect'
import * as Stream from 'effect/Stream'
import { AsyncResult, Atom } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { toolRuntime } from './runtime'
import { Fetch } from './services'
import { settled, settledValue, testRegistry } from './testing'
import { workerCall, workerReplies, type WorkerHandle } from './worker'

/**
 * The behaviours `docs/state-atoms.md` relies on, pinned against the Effect release in use: when an
 * upgrade changes one, this fails before a tool does.
 */
describe('state atoms', () => {
  it('gives a read the test’s fetch through the services', async () => {
    const asked: string[] = []
    const registry = testRegistry({
      fetch: async (url) => {
        asked.push(url)
        return { ok: true, status: 200, json: async () => ({ n: 3 }) }
      },
    })
    const read = toolRuntime.atom(
      Effect.gen(function* () {
        const { fetch } = yield* Fetch
        const answer = yield* Effect.promise((signal) => fetch('https://example.test/n', { signal }))
        return yield* Effect.promise(() => answer.json() as Promise<{ n: number }>)
      }),
    )
    expect(await settledValue(registry, read)).toEqual({ n: 3 })
    expect(asked).toEqual(['https://example.test/n'])
  })

  it('aborts the superseded request when its input changes', async () => {
    const signals: AbortSignal[] = []
    const input = Atom.make(1).pipe(Atom.keepAlive)
    const read = Atom.make((get) => {
      const n = get(input)
      return Effect.tryPromise((signal) => {
        signals.push(signal)
        return new Promise<number>((resolve) => setTimeout(() => resolve(n * 10), n === 1 ? 50 : 1))
      })
    })
    const registry = testRegistry()
    const release = registry.mount(read)
    registry.set(input, 2)
    expect(await settledValue(registry, read)).toBe(20)
    expect(signals.map((s) => s.aborted)).toEqual([true, false])
    release()
  })

  it('keeps the last value, marked waiting, while the next is read', async () => {
    const input = Atom.make(1).pipe(Atom.keepAlive)
    const read = Atom.make((get) => {
      const n = get(input)
      return Effect.promise(() => new Promise<number>((resolve) => setTimeout(() => resolve(n), 5)))
    })
    const registry = testRegistry()
    expect(await settledValue(registry, read)).toBe(1)
    const release = registry.mount(read)
    registry.set(input, 2)
    const during = registry.get(read)
    expect(AsyncResult.isSuccess(during) && during.waiting && during.value).toBe(1)
    expect(await settledValue(registry, read)).toBe(2)
    release()
  })

  it('reruns a dependent only when its projection changes (withEquality)', async () => {
    const plan = Atom.make({ blocks: [1], reviews: 'a' }).pipe(Atom.keepAlive)
    const calculated = Atom.make((get) => get(plan).blocks).pipe(
      Atom.withEquality((a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i])),
    )
    let runs = 0
    const run = Atom.make((get) => {
      const blocks = get(calculated)
      runs++
      return Effect.succeed(blocks.length)
    })
    const registry = testRegistry()
    const release = registry.mount(run)
    await settled(registry, run)
    registry.set(plan, { blocks: [1], reviews: 'b' })
    await settled(registry, run)
    expect(runs).toBe(1)
    registry.set(plan, { blocks: [1, 2], reviews: 'b' })
    expect(await settledValue(registry, run)).toBe(2)
    expect(runs).toBe(2)
    release()
  })

  it('lets a newer call of a function atom supersede an older one', async () => {
    const signals: AbortSignal[] = []
    const read = Atom.fn((n: number) =>
      Effect.tryPromise((signal) => {
        signals.push(signal)
        return new Promise<number>((resolve) => setTimeout(() => resolve(n), n === 1 ? 50 : 1))
      }),
    ).pipe(Atom.keepAlive)
    const registry = testRegistry()
    registry.set(read, 1)
    registry.set(read, 2)
    expect(await settledValue(registry, read)).toBe(2)
    expect(signals.map((s) => s.aborted)).toEqual([true, false])
  })

  it('terminates a worker when it answers, fails or is superseded', async () => {
    const made: { terminated: boolean; handle: WorkerHandle }[] = []
    const fakeWorker = (answer: (post: (data: unknown) => void, h: WorkerHandle) => void) => () => {
      const entry = { terminated: false } as (typeof made)[number]
      const handle: WorkerHandle = {
        onmessage: null,
        onerror: null,
        postMessage: () => answer((data) => handle.onmessage?.({ data } as MessageEvent), handle),
        terminate: () => {
          entry.terminated = true
        },
      }
      entry.handle = handle
      made.push(entry)
      return handle
    }
    const answers = await Effect.runPromise(
      Effect.scoped(
        workerCall<number>(
          fakeWorker((post) => setTimeout(() => post(7), 1)),
          'go',
        ),
      ),
    )
    expect(answers).toBe(7)
    expect(made[0].terminated).toBe(true)

    const failed = await Effect.runPromise(
      Effect.scoped(
        workerCall<number>(
          fakeWorker((_, h) => setTimeout(() => h.onerror?.({ message: '' } as ErrorEvent), 1)),
          'go',
          { startFailure: 'Could not start.' },
        ),
      ).pipe(Effect.flip),
    )
    expect(failed.message).toBe('Could not start.')
    expect(made[1].terminated).toBe(true)

    const input = Atom.make(1).pipe(Atom.keepAlive)
    const run = Atom.make((get) =>
      workerCall<number>(
        fakeWorker(() => {}),
        get(input),
      ),
    )
    const registry = testRegistry()
    const release = registry.mount(run)
    expect(made[2].terminated).toBe(false)
    registry.set(input, 2)
    expect(made[2].terminated).toBe(true)
    release()
    registry.dispose()
    expect(made[3].terminated).toBe(true)

    // In a run atom the call is its own scope: an answer terminates the worker, the input unchanged.
    const answered = Atom.make((get) =>
      workerCall<number>(
        fakeWorker((post) => setTimeout(() => post(get(input) * 10), 1)),
        'go',
      ),
    )
    const kept = testRegistry({ initialValues: [[input, 3]] })
    expect(await settledValue(kept, answered)).toBe(30)
    expect(made[4].terminated).toBe(true)
    kept.dispose()
  })

  it('streams a worker’s replies to its last, then terminates it', async () => {
    let terminated = false
    const start = (): WorkerHandle => {
      const handle: WorkerHandle = {
        onmessage: null,
        onerror: null,
        postMessage: () =>
          ['a', 'b', 'done', 'ignored'].forEach((data, i) =>
            setTimeout(() => handle.onmessage?.({ data } as MessageEvent), i + 1),
          ),
        terminate: () => {
          terminated = true
        },
      }
      return handle
    }
    const replies = await Effect.runPromise(
      Stream.runCollect(workerReplies<string>(start, 'go', { last: (reply) => reply === 'done' })),
    )
    expect(replies).toEqual(['a', 'b', 'done'])
    expect(terminated).toBe(true)
  })
})
