import * as Option from 'effect/Option'
import { AsyncResult, type AtomRegistry } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import type { WorkerHandle } from '@/lib/state/worker'
import type { OldForestDrawing } from '../oldForest/drawing'
import type { OldForestAsk, OldForestReply } from '../oldForest/protocol'
import { emptyPlan } from '../plan'
import type { OldForestRecord } from '../records'
import {
  drawWanted,
  oldForestCalculationAtom,
  oldForestConnectionAtom,
  oldForestDrawAtom,
  oldForestDrawingAtom,
  oldForestWorkerAtom,
  type OldForestDrawState,
  type OldForestRunState,
} from './oldForest'
import { planAtom } from './plan'

/** Fake old forest workers: each ask is held until the test answers it. */
function fakeWorkers() {
  const made: { asks: OldForestAsk[]; terminated: boolean; answer: (reply: OldForestReply) => void }[] = []
  const start = (): WorkerHandle => {
    const handle: WorkerHandle = {
      onmessage: null,
      onerror: null,
      postMessage: (message) => void entry.asks.push(message as OldForestAsk),
      terminate: () => {
        entry.terminated = true
      },
    }
    const entry = {
      asks: [] as OldForestAsk[],
      terminated: false,
      answer: (data: OldForestReply) => handle.onmessage?.({ data }),
    }
    made.push(entry)
    return handle
  }
  return { made, start }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup() {
  const workers = fakeWorkers()
  const plan = emptyPlan()
  const registry = testRegistry({
    now: new Date(2026, 11, 10, 12),
    initialValues: [
      [planAtom, plan],
      [oldForestWorkerAtom, { start: workers.start }],
    ],
  })
  return { workers, plan, registry }
}

const runState = (registry: AtomRegistry.AtomRegistry): OldForestRunState =>
  Option.getOrElse(AsyncResult.value(registry.get(oldForestCalculationAtom)), () => ({ status: 'idle' }) as const)

describe('the old forest worker as atoms', () => {
  it('calculates on the page’s one worker and keeps the record in the plan', async () => {
    const { workers, plan, registry } = setup()
    const release = registry.mount(oldForestCalculationAtom)
    expect(workers.made).toHaveLength(0)
    registry.set(oldForestCalculationAtom, { plan, key: 'k1' })
    await tick()
    expect(workers.made).toHaveLength(1)
    const ask = workers.made[0].asks[0]
    expect(ask).toMatchObject({ kind: 'calculate', id: 1, key: 'k1', ranOn: '2026-12-10' })
    expect(ask.plan.checks).toBeUndefined()

    workers.made[0].answer({ id: 1, progress: 'Reading stands…' })
    await tick()
    expect(runState(registry)).toEqual({ status: 'running', progress: 'Reading stands…' })

    const record = { key: 'k1', schedules: [] } as unknown as OldForestRecord
    workers.made[0].answer({ id: 1, record })
    await tick()
    expect(runState(registry)).toEqual({ status: 'idle' })
    expect(registry.get(planAtom).checks?.oldForest).toBe(record)
    expect(workers.made[0].terminated).toBe(false)
    release()
  })

  it('draws only while the map reads the draw, on the same worker, and keeps the drawing', async () => {
    const { workers, plan, registry } = setup()
    registry.set(oldForestCalculationAtom, { plan, key: 'k1' })
    const releaseCalc = registry.mount(oldForestCalculationAtom)
    await tick()

    const wanted = drawWanted('k1', 's1', 2030)
    const draw = oldForestDrawAtom(wanted)
    // Nothing is asked of the worker until the layer reads the draw.
    expect(workers.made[0].asks).toHaveLength(1)
    const release = registry.mount(draw)
    await tick()
    expect(workers.made).toHaveLength(1)
    expect(workers.made[0].asks[1]).toMatchObject({ kind: 'draw', id: 2, key: 'k1', schedule: 's1', year: 2030 })
    expect(Option.getOrNull(AsyncResult.value(registry.get(draw)))).toMatchObject({ status: 'drawing', year: 2030 })

    const drawing = { key: 'k1', schedule: 's1', year: 2030 } as unknown as OldForestDrawing
    workers.made[0].answer({ id: 2, drawing })
    await tick()
    expect(registry.get(oldForestDrawingAtom)).toBe(drawing)
    expect(Option.getOrNull(AsyncResult.value(registry.get(draw)))).toEqual({
      status: 'drawn',
    } satisfies OldForestDrawState)
    release()
    releaseCalc()
  })

  it('stops: every ask ends, a cancelled calculation is idle, the map says it stopped, and the next ask starts again', async () => {
    const { workers, plan, registry } = setup()
    const releaseCalc = registry.mount(oldForestCalculationAtom)
    registry.set(oldForestCalculationAtom, { plan, key: 'k1' })
    const draw = oldForestDrawAtom(drawWanted('k1', 's1', 2030))
    const releaseDraw = registry.mount(draw)
    await tick()
    registry.get(oldForestConnectionAtom).stop()
    await tick()
    expect(workers.made[0].terminated).toBe(true)
    expect(runState(registry)).toEqual({ status: 'idle' })
    expect(Option.getOrNull(AsyncResult.value(registry.get(draw)))).toEqual({ status: 'stopped' })

    registry.set(oldForestCalculationAtom, { plan, key: 'k2' })
    await tick()
    expect(workers.made).toHaveLength(2)
    releaseDraw()
    releaseCalc()
  })

  it('shows a failed calculation with the worker’s own message', async () => {
    const { workers, plan, registry } = setup()
    const release = registry.mount(oldForestCalculationAtom)
    registry.set(oldForestCalculationAtom, { plan, key: 'k1' })
    await tick()
    workers.made[0].answer({ id: 1, error: 'DataBC did not answer.' })
    await tick()
    expect(runState(registry)).toEqual({ status: 'failed', error: 'DataBC did not answer.' })
    release()
  })

  it('stops the worker when the page’s registry goes', async () => {
    const { workers, plan, registry } = setup()
    const release = registry.mount(oldForestCalculationAtom)
    registry.set(oldForestCalculationAtom, { plan, key: 'k1' })
    await tick()
    release()
    registry.dispose()
    expect(workers.made[0].terminated).toBe(true)
  })
})
