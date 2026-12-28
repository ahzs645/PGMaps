/**
 * The helpers promoted from the tools after wave 3 (`docs/state-atoms.md`): each tool's own tests
 * still pin it where it is used; these pin the shared piece on its own.
 */
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Option from 'effect/Option'
import * as Stream from 'effect/Stream'
import { AsyncResult, Atom, AtomRegistry } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { atomStore, sameFields } from './atomStore'
import { capabilityAtom, refusing } from './capability'
import { answeredSince, numberedReads } from './numberedReads'
import { afterQuiet } from './quiet'
import { lastRead } from './results'
import { tick } from './testing'
import { sameUndoStatus, undoStatusAtom, undoStatusOf } from './undo'
import { exclusiveAsks, withErrorText, workerConnection, type WorkerHandle } from './worker'

describe('lastRead', () => {
  it('keeps the last value through a failure and gives the failure and its message once settled', () => {
    expect(lastRead(AsyncResult.initial())).toEqual({ data: undefined, loading: true, failure: undefined, error: '' })
    const success = AsyncResult.success(3)
    expect(lastRead(success)).toEqual({ data: 3, loading: false, failure: undefined, error: '' })
    const error = Error('Gone')
    const failed = AsyncResult.failure(Cause.fail(error), { previousSuccess: Option.some(success) })
    expect(lastRead(failed)).toEqual({ data: 3, loading: false, failure: error, error: 'Gone' })
    expect(lastRead(AsyncResult.waiting(failed))).toEqual({ data: 3, loading: true, failure: undefined, error: '' })
    expect(lastRead(AsyncResult.failure(Cause.fail('text'))).error).toBe('text')
  })
})

describe('numbered reads', () => {
  it('numbers each read and aborts the one still going', () => {
    const reads = numberedReads()
    const first = reads.next()
    expect(first.number).toBe(1)
    const second = reads.next()
    expect(second.number).toBe(2)
    expect(first.signal.aborted).toBe(true)
    expect(second.signal.aborted).toBe(false)
    reads.stop()
    expect(second.signal.aborted).toBe(true)
    expect(reads.asked()).toBe(2)
  })

  it('shows a panel only an answer to a read asked since it joined', () => {
    expect(answeredSince({ asked: 1, answerOf: 0 }, 1)).toBe(false)
    expect(answeredSince({ asked: 2, answerOf: 1 }, 2)).toBe(false)
    expect(answeredSince({ asked: 2, answerOf: 2 }, 2)).toBe(true)
  })
})

describe('undo status', () => {
  it('changes only when Undo or Redo gains or loses its step', () => {
    const history = Atom.make({ past: [1], future: [] as number[], present: 2 }).pipe(Atom.keepAlive)
    const status = undoStatusAtom(history, (h) => h, 'test:undo')
    const registry = AtomRegistry.make()
    const seen: unknown[] = []
    registry.subscribe(status, (value) => seen.push(value), { immediate: true })
    registry.set(history, { past: [1, 2], future: [], present: 3 })
    registry.set(history, { past: [1], future: [3], present: 2 })
    expect(seen).toEqual([
      { canUndo: true, canRedo: false },
      { canUndo: true, canRedo: true },
    ])
    expect(undoStatusOf({ past: [], future: [] })).toEqual({ canUndo: false, canRedo: false })
    expect(sameUndoStatus({ canUndo: true, canRedo: false }, { canUndo: true, canRedo: false })).toBe(true)
  })
})

describe('a capability atom', () => {
  it('refuses by name until it is given, and keeps what it is given', async () => {
    const reader = capabilityAtom('test:reader', { read: refusing('No reader was given.') })
    const registry = AtomRegistry.make()
    await expect(registry.get(reader).read('x')).rejects.toThrow('No reader was given.')
    const given = { read: async (key: unknown) => `read ${String(key)}` }
    const withReader = AtomRegistry.make({ initialValues: [[reader, given]] })
    expect(await withReader.get(reader).read('x')).toBe('read x')
  })
})

describe('an atom as a store', () => {
  it('reads when called, tells its listeners and changes nothing for an equal value', () => {
    const state = Atom.make({ open: false, tab: 'a' }).pipe(Atom.keepAlive)
    const registry = AtomRegistry.make()
    const store = atomStore(registry, state, sameFields)
    let told = 0
    const unsubscribe = store.subscribe(() => told++)
    const before = store.get()
    store.set({ open: false, tab: 'a' })
    expect(store.get()).toBe(before)
    expect(told).toBe(0)
    store.set({ open: true, tab: 'a' })
    expect(store.get()).toEqual({ open: true, tab: 'a' })
    expect(told).toBe(1)
    unsubscribe()
    store.set({ open: false, tab: 'b' })
    expect(told).toBe(1)
  })
})

describe('a run that waits for quiet', () => {
  it('runs once, after the wait, for the last of several writes', async () => {
    const ran: number[] = []
    const check = Atom.fn((n: number) =>
      afterQuiet(
        20,
        Effect.sync(() => {
          ran.push(n)
          return n
        }),
      ),
    ).pipe(Atom.keepAlive)
    const registry = AtomRegistry.make()
    const release = registry.mount(check)
    registry.set(check, 1)
    await tick(5)
    registry.set(check, 2)
    await tick(5)
    registry.set(check, 3)
    expect(ran).toEqual([])
    await tick(40)
    expect(ran).toEqual([3])
    release()
  })
})

type Ask = { kind: string }
type Reply = { id: number; progress?: boolean }

function fakeWorkers() {
  const made: { handle: WorkerHandle; terminated: boolean }[] = []
  const start = (): WorkerHandle => {
    const entry = { terminated: false } as (typeof made)[number]
    entry.handle = {
      onmessage: null,
      onerror: null,
      postMessage: () => {},
      terminate: () => {
        entry.terminated = true
      },
    }
    made.push(entry)
    return entry.handle
  }
  return { made, start }
}

describe('a worker with a given error text', () => {
  it('gives the text when the error has no message of its own', () => {
    const w = fakeWorkers()
    const worker = withErrorText(w.start(), 'It stopped.')
    const messages: (string | undefined)[] = []
    worker.onerror = (event) => messages.push(event.message)
    w.made[0].handle.onerror?.({})
    w.made[0].handle.onerror?.({ message: 'Its own.' })
    expect(messages).toEqual(['It stopped.', 'Its own.'])
    worker.terminate()
    expect(w.made[0].terminated).toBe(true)
  })
})

describe('one ask at a time', () => {
  const setup = () => {
    const w = fakeWorkers()
    const connection = workerConnection<Ask, Reply>(w.start, { idOf: (r) => r.id, last: (r) => !r.progress })
    return { w, exclusive: exclusiveAsks(connection, { last: (r) => !r.progress }) }
  }
  const run = (stream: Stream.Stream<Reply, unknown>) => Effect.runFork(Stream.runCollect(stream))

  it('stops a busy worker for the next ask, and keeps an idle one', async () => {
    const { w, exclusive } = setup()
    const first = run(exclusive.ask({ kind: 'a' }))
    await tick()
    expect(exclusive.busy()).toBe(true)
    const second = run(exclusive.ask({ kind: 'b' }))
    await tick()
    // The first worker was working: stopped, its ask failed, and a second worker answers.
    expect(w.made[0].terminated).toBe(true)
    const failed = await Effect.runPromise(Effect.flip(Fiber.join(first)))
    expect(failed).toMatchObject({ _tag: 'WorkerStopped', message: 'Superseded.' })
    w.made[1].handle.onmessage?.({ data: { id: 2 } })
    await Effect.runPromise(Fiber.join(second))
    expect(exclusive.busy()).toBe(false)
    const third = run(exclusive.ask({ kind: 'c' }))
    await tick()
    // The worker was idle: kept for the next ask.
    expect(w.made).toHaveLength(2)
    expect(w.made[1].terminated).toBe(false)
    w.made[1].handle.onmessage?.({ data: { id: 3 } })
    await Effect.runPromise(Fiber.join(third))
  })

  it('stays busy after an ask is interrupted, since its worker is still working', async () => {
    const { w, exclusive } = setup()
    const first = run(exclusive.ask({ kind: 'a' }))
    await tick()
    await Effect.runPromise(Fiber.interrupt(first))
    expect(exclusive.busy()).toBe(true)
    run(exclusive.ask({ kind: 'b' }))
    await tick()
    expect(w.made[0].terminated).toBe(true)
  })
})
