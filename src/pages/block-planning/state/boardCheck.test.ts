import { AsyncResult, Atom } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import type { BoardCheck } from '../boardCheck'
import { addCrossing, setTitle } from '../edits'
import { samplePlan, type Plan } from '../plan'
import { boardCheckKey } from '../records'
import { boardCheckRunAtom, boardCheckWorkerAtom } from './boardCheck'
import { fakeWorkers, tick } from '@/lib/state/testing'
import { planAtom } from './plan'
import { failureText, settledSuccess } from '@/lib/state/results'

const check = {
  firesLeftOut: 3,
  years: [
    { year: 2015, modelled: { classes: [{ percent: 40 }, { percent: null }], totalHa: 120 } },
    { year: 2018, modelled: { classes: [{ percent: 35 }, { percent: 10 }], totalHa: 140 } },
  ],
} as unknown as BoardCheck

function checker(plan: Plan = samplePlan()) {
  const workers = fakeWorkers()
  const registry = testRegistry({
    now: new Date('2026-12-10T12:00:00Z'),
    initialValues: [
      [planAtom, plan],
      [boardCheckWorkerAtom, { start: workers.start }],
    ],
  })
  const release = registry.mount(boardCheckRunAtom)
  return { registry, workers, release, plan }
}

describe('the Board check as atoms', () => {
  it('runs on the plan as clicked, keeps its record in the plan, and terminates the worker', async () => {
    const { registry, workers, plan } = checker()
    registry.set(boardCheckRunAtom, plan)
    await tick()
    expect(workers.made).toHaveLength(1)
    const sent = workers.made[0].sent[0] as { plan: Plan }
    expect(sent.plan.reviews).toEqual({})
    expect(sent.plan.checks).toBeUndefined()
    // An edit after the click changes neither what was sent nor the key the record is kept under.
    registry.update(planAtom, (p) => setTitle(p, 'Edited while running'))
    expect(AsyncResult.isWaiting(registry.get(boardCheckRunAtom))).toBe(true)
    workers.made[0].answer({ result: check })
    await tick()
    expect(settledSuccess(registry.get(boardCheckRunAtom))).toBe('kept')
    expect(workers.made[0].terminated).toBe(true)
    const kept = registry.get(planAtom)
    expect(kept.title).toBe('Edited while running')
    expect(kept.checks?.board).toEqual({
      ranOn: '2026-12-10',
      key: boardCheckKey(plan),
      firesLeftOut: 3,
      years: [
        { year: 2015, shares: [40, null], totalHa: 120 },
        { year: 2018, shares: [35, 10], totalHa: 140 },
      ],
    })
  })

  it('says when the Board published nothing, and keeps nothing', async () => {
    const { registry, workers, plan } = checker()
    registry.set(boardCheckRunAtom, plan)
    await tick()
    workers.made[0].answer({ result: null })
    await tick()
    expect(settledSuccess(registry.get(boardCheckRunAtom))).toBe('none')
    expect(registry.get(planAtom).checks?.board).toBeUndefined()
    expect(workers.made[0].terminated).toBe(true)
  })

  it('shows the worker’s error, or that it could not start, and keeps nothing', async () => {
    const { registry, workers, plan } = checker()
    registry.set(boardCheckRunAtom, plan)
    await tick()
    workers.made[0].answer({ error: 'No unit.' })
    await tick()
    expect(failureText(registry.get(boardCheckRunAtom), 'x')).toBe('No unit.')
    expect(workers.made[0].terminated).toBe(true)
    registry.set(boardCheckRunAtom, plan)
    await tick()
    workers.made[1].fail('')
    await tick()
    expect(failureText(registry.get(boardCheckRunAtom), 'x')).toBe('The check could not start.')
    expect(workers.made[1].terminated).toBe(true)
    expect(registry.get(planAtom).checks?.board).toBeUndefined()
  })

  it('terminates the worker on a second click, on Cancel and when the registry goes', async () => {
    const { registry, workers, plan } = checker()
    registry.set(boardCheckRunAtom, plan)
    await tick()
    registry.set(boardCheckRunAtom, plan)
    await tick()
    expect(workers.made[0].terminated).toBe(true)
    expect(workers.made[1].terminated).toBe(false)
    workers.made[0].answer({ result: check })
    await tick()
    expect(registry.get(planAtom).checks?.board).toBeUndefined()
    registry.set(boardCheckRunAtom, Atom.Reset)
    await tick()
    expect(workers.made[1].terminated).toBe(true)
    expect(AsyncResult.isInitial(registry.get(boardCheckRunAtom))).toBe(true)
    registry.set(boardCheckRunAtom, plan)
    await tick()
    registry.dispose()
    await tick()
    expect(workers.made[2].terminated).toBe(true)
  })

  it('starts nothing on a plan edit', async () => {
    const { registry, workers } = checker()
    registry.update(planAtom, (p) => addCrossing(p, p.blocks[0].id, p.reviewSchedule, 'C1').plan)
    registry.update(planAtom, (p) => setTitle(p, 'Edited'))
    await tick()
    expect(workers.made).toHaveLength(0)
  })
})
