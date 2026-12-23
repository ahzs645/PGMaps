import * as Cause from 'effect/Cause'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Option from 'effect/Option'
import * as Stream from 'effect/Stream'
import { AsyncResult, Atom } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { notAsked, progressStream, readFailure, readFamily, readStates, readWithProgress, requestAtoms } from './reads'
import { causeMessage, failureText, readStatus, settledSuccess, shownRead } from './results'
import { Fetch } from './services'
import { settled, testRegistry, tick } from './testing'

class Failed extends Data.TaggedError('Failed')<{ readonly message: string }> {}

describe('showing a read', () => {
  it('prints a failure the way each tool did', () => {
    expect(causeMessage(Cause.fail(Error('Bad.')))).toBe('Bad.')
    expect(causeMessage(Cause.fail(Error('')))).toBe('')
    expect(causeMessage(Cause.fail(42))).toBe('42')
    expect(causeMessage(Cause.fail(Error('')), 'Fallback.')).toBe('Fallback.')
    expect(causeMessage(Cause.fail('Said.'), 'Fallback.')).toBe('Said.')
    expect(causeMessage(Cause.fail(42), 'Fallback.')).toBe('Fallback.')
  })

  it('reads settled values and failures only once nothing newer runs', () => {
    const failed = AsyncResult.failure<number, Failed>(Cause.fail(new Failed({ message: 'No.' })))
    const success = AsyncResult.success<number, Failed>(1)
    expect(failureText(failed, 'x')).toBe('No.')
    expect(failureText(AsyncResult.waiting(failed), 'x')).toBeUndefined()
    expect(settledSuccess(success)).toBe(1)
    expect(settledSuccess(AsyncResult.waiting(success))).toBeUndefined()
    expect(readStatus(AsyncResult.initial())).toMatchObject({ loading: true, error: null })
    expect(readStatus(failed)).toMatchObject({ loading: false, error: 'No.' })
    expect(shownRead(AsyncResult.waiting(failed))).toEqual({ data: null, error: '' })
    expect(shownRead(failed)).toEqual({ data: null, error: 'No.' })
    expect(
      shownRead(AsyncResult.failure<number, Failed>(Cause.die('boom'), { previousSuccess: Option.some(success) })),
    ).toEqual({
      data: 1,
      error: 'boom',
    })
  })
})

describe('reads with progress', () => {
  it('streams a callback’s progress, then the answer, and aborts the read when interrupted', async () => {
    const steps = await Effect.runPromise(
      Stream.runCollect(
        readWithProgress(async (_signal, onProgress: (p: string) => void) => {
          onProgress('one')
          onProgress('two')
          return 3
        }, readFailure),
      ),
    )
    expect(steps).toEqual([{ progress: 'one' }, { progress: 'two' }, { done: 3 }])

    let aborted = false
    let started = () => {}
    const reading = new Promise<void>((resolve) => (started = resolve))
    const fiber = Effect.runFork(
      Stream.runDrain(
        readWithProgress(
          (signal) =>
            new Promise<number>(() => {
              signal.addEventListener('abort', () => (aborted = true))
              started()
            }),
          readFailure,
        ),
      ),
    )
    // Effect starts the read from `setImmediate`, which a zero timer (`tick()`) can beat on a slow
    // machine: a stream interrupted before its read starts has nothing to abort.
    await reading
    await Effect.runPromise(Fiber.interrupt(fiber))
    expect(aborted).toBe(true)
  })

  it('turns a panel’s read into states that never fail', async () => {
    const states = await Effect.runPromise(
      Stream.runCollect(
        readStates({
          first: 'starting',
          read: Effect.succeed(
            readWithProgress(async (_signal, onProgress: (p: string) => void) => {
              onProgress('half')
              throw Error('Gone.')
            }, readFailure),
          ),
          progress: (p) => `reading ${p}`,
          done: () => 'done',
          failed: (message) => `failed: ${message}`,
        }),
      ),
    )
    expect(states).toEqual(['starting', 'reading half', 'failed: Gone.'])
  })

  it('keeps the last progress as the previous value when a failing progress stream fails', async () => {
    const atom = Atom.make(
      progressStream<string, number, Failed, never>(
        (emit) =>
          Effect.gen(function* () {
            emit('half')
            yield* Effect.sleep(1)
            return yield* new Failed({ message: 'No.' })
          }),
        (n) => `answer ${n}`,
      ),
    )
    const result = await settled(testRegistry(), atom)
    expect(shownRead(result)).toEqual({ data: 'half', error: 'No.' })
  })
})

describe('read families', () => {
  it('shares one read between equal requests, with the registry’s services', async () => {
    let reads = 0
    const family = readFamily('test:read', (request: { path: string }) =>
      Effect.gen(function* () {
        const { fetch } = yield* Fetch
        reads += 1
        const response = yield* Effect.promise(() => fetch(request.path))
        return yield* Effect.promise(() => response.text())
      }),
    )
    const registry = testRegistry({ fetch: async (url) => new Response(`read ${url}`) })
    expect(family({ path: 'a' })).toBe(family({ path: 'a' }))
    const [a, b] = await Promise.all([
      settled(registry, family({ path: 'a' })),
      settled(registry, family({ path: 'a' })),
    ])
    expect(AsyncResult.getOrElse(a, () => '')).toBe('read a')
    expect(AsyncResult.getOrElse(b, () => '')).toBe('read a')
    expect(reads).toBe(1)
  })

  it('keys atoms by a request’s identity, and never asks for what is not asked', () => {
    const atoms = requestAtoms((request: { n: number }) => Atom.make(request.n))
    const request = { n: 1 }
    expect(atoms(request)).toBe(atoms(request))
    expect(atoms({ n: 1 })).not.toBe(atoms(request))
    expect(testRegistry().get(notAsked('test:not-asked'))._tag).toBe('Initial')
  })

  it('refreshes an atom nobody reads without starting it', async () => {
    let runs = 0
    const atom = Atom.make(Effect.sync(() => ++runs))
    const registry = testRegistry()
    registry.refresh(atom)
    await tick()
    expect(runs).toBe(0)
    const release = registry.mount(atom)
    expect(runs).toBe(1)
    registry.refresh(atom)
    expect(runs).toBe(2)
    release()
  })
})
