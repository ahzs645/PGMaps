import { describe, expect, it } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import { addCrossing, setTitle } from '../edits'
import { samplePlan, type Plan } from '../plan'
import { fakeWorkers, tick } from './fakeWorkers.testing'
import { planAtom } from './plan'
import { riparianOverlapAtom, riparianWorkerAtom } from './riparian'
import { shownChoiceAtom, shownFor } from './shown'

const zones = (source: string): Plan['zones'] => ({ source, layer: { type: 'FeatureCollection', features: [] } })

function measuring(plan: Plan) {
  const workers = fakeWorkers()
  const registry = testRegistry({
    initialValues: [
      [planAtom, plan],
      [shownChoiceAtom, shownFor(plan)],
      [riparianWorkerAtom, { start: workers.start }],
    ],
  })
  const atom = riparianOverlapAtom(plan.blocks[0].id)
  const release = registry.mount(atom)
  return { registry, workers, atom, release }
}

describe('the riparian overlap as atoms', () => {
  it('measures nothing without zones', async () => {
    const { registry, workers, atom } = measuring({ ...samplePlan(), zones: undefined })
    await tick()
    expect(registry.get(atom)).toBeNull()
    expect(workers.made).toHaveLength(0)
  })

  it('measures the shown shape against the zones, off the page, and terminates the worker on its answer', async () => {
    const plan = { ...samplePlan(), zones: zones('Test zones') }
    const { registry, workers, atom } = measuring(plan)
    await tick()
    expect(registry.get(atom)).toEqual({ pending: true })
    expect(workers.made).toHaveLength(1)
    expect(workers.made[0].sent[0]).toEqual({ geometry: plan.blocks[0].shapes[0].geometry, zones: plan.zones })
    workers.made[0].answer({ ha: 1.25 })
    await tick()
    expect(registry.get(atom)).toEqual({ ha: 1.25 })
    expect(workers.made[0].terminated).toBe(true)
  })

  it('measures again only when the shape or the zones change, and supersedes the older worker', async () => {
    const { registry, workers, atom } = measuring({ ...samplePlan(), zones: zones('Test zones') })
    await tick()
    registry.update(planAtom, (p) => setTitle(p, 'Another title'))
    registry.update(planAtom, (p) => addCrossing(p, p.blocks[0].id, p.reviewSchedule, 'C1').plan)
    await tick()
    expect(workers.made).toHaveLength(1)
    registry.update(planAtom, (p) => ({ ...p, zones: zones('Other zones') }))
    await tick()
    expect(workers.made).toHaveLength(2)
    expect(workers.made[0].terminated).toBe(true)
    expect(registry.get(atom)).toEqual({ pending: true })
    workers.made[1].answer({ error: 'Bad zone.' })
    await tick()
    expect(registry.get(atom)).toEqual({ error: 'Bad zone.' })
  })

  it('reports a worker that fails, and terminates it when nobody reads the overlap', async () => {
    const { registry, workers, atom, release } = measuring({ ...samplePlan(), zones: zones('Test zones') })
    await tick()
    workers.made[0].fail('Out of memory.')
    await tick()
    expect(registry.get(atom)).toEqual({ error: 'Out of memory.' })
    registry.update(planAtom, (p) => ({ ...p, zones: zones('Again') }))
    await tick()
    release()
    await tick(5)
    expect(workers.made[1].terminated).toBe(true)
  })
})
