import { describe, expect, it } from 'vitest'
import { settled, settledValue, testRegistry } from '@/lib/state/testing'
import type { WorkerHandle } from '@/lib/state/worker'
import type { WinterRangeWorkerRequest, WinterRangeWorkerResponse } from '../warsWinterRangeProtocol'
import {
  warsWinterRangeAskAtom,
  warsWinterRangeLoadAtom,
  warsWinterRangeOverlapAtom,
  warsWinterRangeWorkerAtom,
} from './warsWinterRange'

const coverage = { clippedTo: null, window: null, isProvinceWide: true }

/** A worker that answers as the real one does, after `delay` ms, and records what it was asked. */
function fakeWorkers(options: { delay?: number; failLoad?: string } = {}) {
  const started: { asked: WinterRangeWorkerRequest[]; terminated: boolean }[] = []
  const released: string[] = []
  const start = (): WorkerHandle => {
    const record = { asked: [] as WinterRangeWorkerRequest[], terminated: false }
    started.push(record)
    const worker: WorkerHandle = {
      onmessage: null,
      onerror: null,
      postMessage: (raw) => {
        const message = raw as WinterRangeWorkerRequest
        record.asked.push(message)
        const reply = (data: WinterRangeWorkerResponse) =>
          setTimeout(() => !record.terminated && worker.onmessage?.({ data }), options.delay ?? 0)
        if (message.type === 'load') {
          if (options.failLoad) reply({ type: 'error', id: message.id, stage: 'load', error: options.failLoad })
          else
            reply({
              type: 'loaded',
              id: message.id,
              data: message.mode === 'blob' ? `blob:${started.length}` : { type: 'FeatureCollection', features: [] },
              legend: [],
              coverage,
            })
        } else {
          reply({
            type: 'overlap',
            id: message.id,
            overlap: { total: message.points.length } as never,
          })
        }
      },
      terminate: () => {
        record.terminated = true
      },
    }
    return worker
  }
  return { started, released, worker: { start, release: (url: string) => released.push(url) } }
}

const point = (x: number) => [x, 54] as const

describe('the winter range worker', () => {
  it('starts nothing while the layer is hidden', async () => {
    const fake = fakeWorkers()
    const registry = testRegistry({ initialValues: [[warsWinterRangeWorkerAtom, fake.worker]] })
    expect(await settledValue(registry, warsWinterRangeLoadAtom)).toBeNull()
    expect(await settledValue(registry, warsWinterRangeOverlapAtom)).toBeNull()
    expect(fake.started).toHaveLength(0)
  })

  it('loads once, then asks about the collisions on the same worker after the load', async () => {
    const fake = fakeWorkers({ delay: 2 })
    const registry = testRegistry({ initialValues: [[warsWinterRangeWorkerAtom, fake.worker]] })
    const points = [point(-122), point(-123)]
    registry.set(warsWinterRangeAskAtom, { enabled: true, mode: 'inline', points })
    const releaseLoad = registry.mount(warsWinterRangeLoadAtom)
    const overlap = await settledValue(registry, warsWinterRangeOverlapAtom)
    expect(overlap).toEqual({ total: 2 })
    expect(fake.started).toHaveLength(1)
    expect(fake.started[0].asked.map((ask) => ask.type)).toEqual(['load', 'overlap'])
    expect((await settledValue(registry, warsWinterRangeLoadAtom))?.coverage).toEqual(coverage)
    releaseLoad()
  })

  it('drops an older collisions ask for a newer one, without loading again', async () => {
    const fake = fakeWorkers({ delay: 3 })
    const registry = testRegistry({ initialValues: [[warsWinterRangeWorkerAtom, fake.worker]] })
    registry.set(warsWinterRangeAskAtom, { enabled: true, mode: 'inline', points: [point(-122)] })
    const releaseLoad = registry.mount(warsWinterRangeLoadAtom)
    const releaseOverlap = registry.mount(warsWinterRangeOverlapAtom)
    await settledValue(registry, warsWinterRangeOverlapAtom)
    // The same points, a new array: asked again, as the effect keyed on the array did.
    registry.set(warsWinterRangeAskAtom, { enabled: true, mode: 'inline', points: [point(-122), point(-121)] })
    registry.set(warsWinterRangeAskAtom, { enabled: true, mode: 'inline', points: [point(-1), point(-2), point(-3)] })
    const result = await settled(registry, warsWinterRangeOverlapAtom)
    expect(result._tag === 'Success' && result.value).toEqual({ total: 3 })
    expect(fake.started).toHaveLength(1)
    expect(fake.started[0].asked.filter((ask) => ask.type === 'load')).toHaveLength(1)
    releaseOverlap()
    releaseLoad()
  })

  it('stops the worker and lets go of its blob URL when the layer is hidden or the mode changes', async () => {
    const fake = fakeWorkers()
    const registry = testRegistry({ initialValues: [[warsWinterRangeWorkerAtom, fake.worker]] })
    const releaseLoad = registry.mount(warsWinterRangeLoadAtom)
    registry.set(warsWinterRangeAskAtom, { enabled: true, mode: 'blob', points: [] })
    expect((await settledValue(registry, warsWinterRangeLoadAtom))?.data).toBe('blob:1')
    registry.set(warsWinterRangeAskAtom, { enabled: true, mode: 'inline', points: [] })
    await settledValue(registry, warsWinterRangeLoadAtom)
    expect(fake.started[0].terminated).toBe(true)
    expect(fake.released).toEqual(['blob:1'])
    registry.set(warsWinterRangeAskAtom, { enabled: false, mode: 'inline', points: [] })
    expect(await settledValue(registry, warsWinterRangeLoadAtom)).toBeNull()
    expect(fake.started[1].terminated).toBe(true)
    releaseLoad()
  })

  it('fails the load and the collisions with the worker’s message', async () => {
    const fake = fakeWorkers({ failLoad: 'Dataset is not included in this build' })
    const registry = testRegistry({ initialValues: [[warsWinterRangeWorkerAtom, fake.worker]] })
    registry.set(warsWinterRangeAskAtom, { enabled: true, mode: 'inline', points: [point(-122)] })
    const releaseLoad = registry.mount(warsWinterRangeLoadAtom)
    await expect(settledValue(registry, warsWinterRangeLoadAtom)).rejects.toThrow('Dataset is not included')
    await expect(settledValue(registry, warsWinterRangeOverlapAtom)).rejects.toThrow('Dataset is not included')
    releaseLoad()
  })

  it('stops the worker when the registry goes', async () => {
    const fake = fakeWorkers()
    const registry = testRegistry({ initialValues: [[warsWinterRangeWorkerAtom, fake.worker]] })
    registry.set(warsWinterRangeAskAtom, { enabled: true, mode: 'inline', points: [] })
    const releaseLoad = registry.mount(warsWinterRangeLoadAtom)
    await settledValue(registry, warsWinterRangeLoadAtom)
    registry.dispose()
    expect(fake.started[0].terminated).toBe(true)
    releaseLoad()
  })
})
