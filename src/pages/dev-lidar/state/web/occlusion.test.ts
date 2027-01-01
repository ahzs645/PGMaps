import { expect, it } from 'vitest'
import { fakeWorkers, settledValue, testRegistry, tick } from '@/lib/state/testing'
import { examplePlot } from '../../occlusion/plot'
import { occlusionInputAtom, occlusionReadAtom, occlusionWorkerAtom } from './occlusion'

it('cancels superseded reconstructions and reports a failed replacement', async () => {
  const workers = fakeWorkers()
  const registry = testRegistry({ initialValues: [[occlusionWorkerAtom, { start: workers.start }]] })
  const release = registry.mount(occlusionReadAtom)
  try {
    await tick()
    expect(workers.made[0].sent).toEqual([examplePlot])
    registry.set(occlusionInputAtom, { ...examplePlot })
    await tick()
    expect(workers.made).toHaveLength(1)
    registry.set(occlusionInputAtom, { ...examplePlot, size: 1 })
    await tick()
    expect(workers.made[0].terminated).toBe(true)
    workers.made[0].answer({ plot: { size: 0.5 } })
    workers.made[1].answer({ plot: { size: 1 } })
    expect((await settledValue(registry, occlusionReadAtom)).size).toBe(1)
    registry.set(occlusionInputAtom, { ...examplePlot, file: new File([], 'sample.las') })
    await tick()
    workers.made[2].answer({ error: 'No time field' })
    await expect(settledValue(registry, occlusionReadAtom)).rejects.toThrow('No time field')
  } finally {
    release()
    registry.dispose()
  }
})
