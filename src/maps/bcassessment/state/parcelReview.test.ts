import { AsyncResult, Atom } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import type { WorkerHandle } from '@/lib/state/worker'
import type { ParcelWorkerReply } from '../bylaws/parcelProtocol'
import { parcelReviewAtom, parcelReviewWorkerAtom, type ParcelReviewAsk } from './parcelReview'

const square: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ],
}
const ask = (id: string, attempt = 0): ParcelReviewAsk => ({ id, geometry: square, pid: '001', attempt })

/** A fake worker that answers after `delay` ms, or reports an error, and records what it was asked. */
function fakeWorkers(answer: (message: unknown) => ParcelWorkerReply | 'error', delay = 1) {
  const made: Array<{ asked: unknown[]; terminated: boolean }> = []
  const start = (): WorkerHandle => {
    const record = { asked: [] as unknown[], terminated: false }
    made.push(record)
    const worker: WorkerHandle = {
      onmessage: null,
      onerror: null,
      postMessage(message) {
        record.asked.push(message)
        setTimeout(() => {
          if (record.terminated) return
          const reply = answer(message)
          if (reply === 'error') worker.onerror?.({ message: 'Uncaught SyntaxError' })
          else worker.onmessage?.({ data: reply })
        }, delay)
      },
      terminate() {
        record.terminated = true
      },
    }
    return worker
  }
  return { made, starter: { start } }
}

describe('the parcel review atom', () => {
  it('asks the worker for the parcel and keeps the ask beside its reply, terminating the worker', async () => {
    const { made, starter } = fakeWorkers(() => ({ error: 'none' }))
    const registry = testRegistry({ initialValues: [[parcelReviewWorkerAtom, starter]] })
    registry.set(parcelReviewAtom, ask('a'))
    const answer = await settledValue(registry, parcelReviewAtom)
    expect(answer.ask.id).toBe('a')
    expect(answer.reply).toEqual({ error: 'none' })
    expect(made[0].asked).toEqual([{ geometry: square, pid: '001' }])
    expect(made[0].terminated).toBe(true)
  })

  it('terminates the older parcel’s worker when another is asked for', async () => {
    const { made, starter } = fakeWorkers(() => ({ error: 'none' }), 20)
    const registry = testRegistry({ initialValues: [[parcelReviewWorkerAtom, starter]] })
    const release = registry.mount(parcelReviewAtom)
    registry.set(parcelReviewAtom, ask('a'))
    registry.set(parcelReviewAtom, ask('b'))
    expect(made[0].terminated).toBe(true)
    const answer = await settledValue(registry, parcelReviewAtom)
    expect(answer.ask.id).toBe('b')
    release()
  })

  it('reset (the selection cleared, the page left) terminates the worker', async () => {
    const { made, starter } = fakeWorkers(() => ({ error: 'none' }), 20)
    const registry = testRegistry({ initialValues: [[parcelReviewWorkerAtom, starter]] })
    const release = registry.mount(parcelReviewAtom)
    registry.set(parcelReviewAtom, ask('a'))
    registry.set(parcelReviewAtom, Atom.Reset)
    expect(made[0].terminated).toBe(true)
    expect(AsyncResult.isInitial(registry.get(parcelReviewAtom))).toBe(true)
    release()
  })

  it('words a worker error and a worker that cannot start as before', async () => {
    const failing = fakeWorkers(() => 'error')
    const registry = testRegistry({ initialValues: [[parcelReviewWorkerAtom, failing.starter]] })
    registry.set(parcelReviewAtom, ask('a'))
    expect((await settledValue(registry, parcelReviewAtom)).reply).toEqual({
      error: 'The parcel review could not load.',
    })
    expect(failing.made[0].terminated).toBe(true)

    const refusing = testRegistry({
      initialValues: [
        [
          parcelReviewWorkerAtom,
          {
            start: () => {
              throw Error('no workers')
            },
          },
        ],
      ],
    })
    refusing.set(parcelReviewAtom, ask('a'))
    expect((await settledValue(refusing, parcelReviewAtom)).reply).toEqual({
      error: 'This browser could not start the parcel review.',
    })
  })
})
