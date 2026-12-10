import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { describe, expect, it, vi } from 'vitest'
import type { PublishedDataset } from '@/features/forest-drought/published'
import { settled, testRegistry } from '@/lib/state/testing'
import type { WorkerHandle } from '@/lib/state/worker'
import type { SimulationResponse } from '../protocol'
import {
  PUBLISHED_TIMEOUT_MESSAGE,
  PUBLISHED_TIMEOUT_MS,
  publishedAttemptAtom,
  publishedDatasetAtom,
  publishedLoaderAtom,
} from './published'
import { droughtRunAtom, droughtWorkerAtom, idleAfterChange, INPUTS_CHANGED, type SimulationState } from './simulation'

/** A worker that sends `replies` one by one and records what it was sent and whether it was stopped. */
function scriptedWorker(replies: SimulationResponse[], fail?: string) {
  const made: { terminated: boolean; sent: unknown[] }[] = []
  const start = (): WorkerHandle => {
    const entry = { terminated: false, sent: [] as unknown[] }
    made.push(entry)
    const handle: WorkerHandle = {
      onmessage: null,
      onerror: null,
      postMessage: (message) => {
        entry.sent.push(message)
        if (fail !== undefined) return void setTimeout(() => handle.onerror?.({ message: fail }), 1)
        // One reply a tick, in order, as a worker posts them.
        void replies.reduce(
          (chain, data) =>
            chain.then(
              () =>
                new Promise<void>((resolve) =>
                  setTimeout(() => {
                    if (!entry.terminated) handle.onmessage?.({ data })
                    resolve()
                  }, 0),
                ),
            ),
          Promise.resolve(),
        )
      },
      terminate: () => {
        entry.terminated = true
      },
    }
    return handle
  }
  return { made, start }
}

const until = (done: () => boolean) =>
  new Promise<void>((resolve) => {
    const check = () => (done() ? resolve() : setTimeout(check, 2))
    check()
  })

const input = { csv: 'x', latitude: 55 as const, soils: [], scenarios: [], summaryPolicy: 'day-weighted' as const }
const complete: SimulationResponse = {
  id: 0,
  type: 'complete',
  result: {} as never,
  elapsedMs: 12,
  dayCount: 365,
}

function watch(worker: ReturnType<typeof scriptedWorker>) {
  const registry = testRegistry({ initialValues: [[droughtWorkerAtom, { start: worker.start }]] })
  const seen: string[] = []
  let last: SimulationState | null = null
  const stop = registry.subscribe(
    droughtRunAtom,
    (run) => {
      const state = run._tag === 'Success' ? run.value : null
      if (state && state !== last) seen.push(state.status === 'running' ? `running ${state.fraction}` : state.status)
      last = state
    },
    { immediate: true },
  )
  return { registry, seen, stop, last: () => last }
}

describe('the drought calculation as an atom', () => {
  it('shows each fraction, then the result, and stops the worker when it answers', async () => {
    const worker = scriptedWorker([{ id: 0, type: 'progress', fraction: 0.5 }, complete])
    const { registry, seen, stop, last } = watch(worker)
    registry.set(droughtRunAtom, input)
    await until(() => last()?.status === 'complete')
    expect(seen).toEqual(['running 0', 'running 0.5', 'complete'])
    expect(worker.made).toHaveLength(1)
    expect(worker.made[0].sent).toEqual([{ ...input, id: 0 }])
    await until(() => worker.made[0].terminated)
    stop()
  })

  it('reports the worker’s own error and a worker that fails', async () => {
    const own = scriptedWorker([{ id: 0, type: 'error', message: 'Bad CSV.' }])
    const a = watch(own)
    a.registry.set(droughtRunAtom, input)
    await until(() => a.last()?.status === 'error')
    expect(a.last()).toEqual({ status: 'error', message: 'Bad CSV.' })
    await until(() => own.made[0].terminated)
    a.stop()

    const broken = scriptedWorker([], '')
    const b = watch(broken)
    b.registry.set(droughtRunAtom, input)
    await until(() => b.last()?.status === 'error')
    expect(b.last()).toMatchObject({ status: 'error', message: expect.stringContaining('calculation worker') })
    await until(() => broken.made[0].terminated)
    b.stop()
  })

  it('a newer run supersedes the older and terminates its worker', async () => {
    const worker = scriptedWorker([{ id: 0, type: 'progress', fraction: 0.2 }, complete])
    const { registry, stop, last } = watch(worker)
    registry.set(droughtRunAtom, input)
    registry.set(droughtRunAtom, { ...input, csv: 'y' })
    expect(worker.made[0].terminated).toBe(true)
    await until(() => last()?.status === 'complete')
    expect(worker.made).toHaveLength(2)
    stop()
  })

  it('Cancel (a reset) and the registry going terminate the worker', async () => {
    const worker = scriptedWorker([{ id: 0, type: 'progress', fraction: 0.2 }])
    const { registry, stop } = watch(worker)
    registry.set(droughtRunAtom, input)
    await until(() => worker.made.length === 1)
    registry.set(droughtRunAtom, Atom.Reset)
    expect(worker.made[0].terminated).toBe(true)
    registry.set(droughtRunAtom, input)
    await until(() => worker.made.length === 2)
    registry.dispose()
    expect(worker.made[1].terminated).toBe(true)
    stop()
  })

  it('says the inputs changed only after a run', () => {
    expect(idleAfterChange({ status: 'idle', message: 'kept' })).toEqual({ status: 'idle', message: 'kept' })
    expect(idleAfterChange({ status: 'running', fraction: 0.3 })).toEqual({ status: 'idle', message: INPUTS_CHANGED })
  })
})

describe('the published table as an atom', () => {
  const table = { bgcUnits: ['SBSmk1'] } as unknown as PublishedDataset

  it('reads once, and again only on Retry, aborting a read Retry supersedes', async () => {
    const signals: AbortSignal[] = []
    let answer: (value: PublishedDataset) => void = () => {}
    const registry = testRegistry({
      initialValues: [
        [
          publishedLoaderAtom,
          {
            load: (signal: AbortSignal) => {
              signals.push(signal)
              return new Promise<PublishedDataset>((resolve) => (answer = resolve))
            },
          },
        ],
      ],
    })
    const release = registry.mount(publishedDatasetAtom)
    expect(signals).toHaveLength(1)
    registry.set(publishedAttemptAtom, 1)
    registry.get(publishedDatasetAtom)
    expect(signals).toHaveLength(2)
    expect(signals[0].aborted).toBe(true)
    answer(table)
    const result = await settled(registry, publishedDatasetAtom)
    expect(result._tag === 'Success' && result.value).toBe(table)
    expect(signals).toHaveLength(2)
    release()
  })

  it('fails with the page’s message after the time limit, aborting the read', async () => {
    vi.useFakeTimers()
    try {
      const signals: AbortSignal[] = []
      const registry = testRegistry({
        initialValues: [
          [
            publishedLoaderAtom,
            {
              load: (signal: AbortSignal) => {
                signals.push(signal)
                return new Promise<PublishedDataset>(() => {})
              },
            },
          ],
        ],
      })
      const release = registry.mount(publishedDatasetAtom)
      await vi.advanceTimersByTimeAsync(PUBLISHED_TIMEOUT_MS + 10)
      const result = registry.get(publishedDatasetAtom)
      expect(result._tag).toBe('Failure')
      expect(Option.getOrUndefined(AsyncResult.error(result))?.message).toBe(PUBLISHED_TIMEOUT_MESSAGE)
      expect(signals[0].aborted).toBe(true)
      release()
    } finally {
      vi.useRealTimers()
    }
  })
})
