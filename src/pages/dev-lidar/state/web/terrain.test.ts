import { Atom } from 'effect/reactivity'
import { expect, it } from 'vitest'
import { fakeWorkers, settledValue, testRegistry, tick } from '@/lib/state/testing'
import { terrainWorkerAtom, terrainRunAtom } from './terrain'

it('runs only on demand, terminates on cancellation and reports worker failures', async () => {
  const { start, made } = fakeWorkers()
  const registry = testRegistry({ initialValues: [[terrainWorkerAtom, { start }]] })
  const release = registry.mount(terrainRunAtom)
  const request = {
    file: {} as File,
    options: { crop: false, thresholdHa: 1, outlet: null, format: 'deflate' as const },
  }
  try {
    expect(made).toHaveLength(0)
    registry.set(terrainRunAtom, request)
    await tick()
    expect(made[0].sent).toEqual([request])
    registry.set(terrainRunAtom, Atom.Reset)
    await tick()
    expect(made[0].terminated).toBe(true)
    registry.set(terrainRunAtom, request)
    await tick()
    made[1].fail('Unable to read DEM')
    expect(await settledValue(registry, terrainRunAtom)).toEqual({ type: 'error', message: 'Unable to read DEM' })
    expect(made[1].terminated).toBe(true)
  } finally {
    release()
    registry.dispose()
  }
})
