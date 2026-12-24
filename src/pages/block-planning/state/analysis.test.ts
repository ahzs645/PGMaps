import { describe, expect, it } from 'vitest'
import type { WorkerHandle } from '@/lib/state/worker'
import { testRegistry } from '@/lib/state/testing'
import { BASELINE_SOURCE_LABELS } from '../baselineImport'
import { addCrossing, setTitle, updateSchedule } from '../edits'
import { periodYears, samplePlan, type Plan } from '../plan'
import { analyzePlan } from '../planAnalysis'
import type { AnalysisState } from './analysis'
import { analysisAtom, planWorkerAtom } from './analysis'
import { planAtom } from './plan'
import { shownChoiceAtom, shownFor } from './shown'

/** A worker that runs the calculation in this process, as `plan.worker.ts` does, and counts its starts. */
function inProcessWorker(fail?: () => string | undefined) {
  const started: { terminated: boolean }[] = []
  const counts = { asked: 0 }
  const start = (): WorkerHandle => {
    const entry = { terminated: false }
    started.push(entry)
    const handle: WorkerHandle = {
      onmessage: null,
      onerror: null,
      postMessage: (data) => {
        const { id, plan, shown } = data as { id: number; plan: Plan; shown: { schedule: string; year: number } }
        counts.asked++
        setTimeout(() => {
          if (entry.terminated) return
          const error = fail?.()
          handle.onmessage?.({ data: error ? { id, error } : { id, result: analyzePlan(plan, shown) } } as MessageEvent)
        }, 1)
      },
      terminate: () => {
        entry.terminated = true
      },
    }
    return handle
  }
  return {
    started,
    start,
    get asked() {
      return counts.asked
    },
  }
}

function planner(plan: Plan, worker: ReturnType<typeof inProcessWorker>) {
  const registry = testRegistry({
    initialValues: [
      [planAtom, plan],
      [shownChoiceAtom, shownFor(plan)],
      [planWorkerAtom, { start: worker.start }],
    ],
  })
  const states: AnalysisState[] = []
  const stop = registry.subscribe(analysisAtom, (s) => states.push(s), { immediate: true })
  const settle = () =>
    new Promise<AnalysisState>((resolve) => {
      const check = () => {
        const s = registry.get(analysisAtom)
        if (s.status !== 'running') resolve(s)
        else setTimeout(check, 2)
      }
      check()
    })
  return { registry, states, settle, stop }
}

describe('the patch run as atoms', () => {
  it('runs once for the plan and again only for what changes the figures', async () => {
    const worker = inProcessWorker()
    const plan = samplePlan()
    const { registry, settle, stop } = planner(plan, worker)
    const first = await settle()
    expect(first.status).toBe('ready')
    expect(worker.started).toHaveLength(1)

    // A title, a crossing, a review schedule: none starts a run.
    registry.update(planAtom, (p) => setTitle(p, 'Renamed'))
    registry.update(planAtom, (p) => addCrossing(p, p.blocks[0].id, p.reviewSchedule, 'Crossing 1').plan)
    expect((await settle()).status).toBe('ready')
    expect(worker.started).toHaveLength(1)

    // A schedule change starts one, and the last result stays up while it runs.
    const schedule = registry.get(planAtom).schedules[0]
    registry.update(planAtom, (p) => updateSchedule(p, schedule.id, { name: `${schedule.name} (2)` }))
    const during = registry.get(analysisAtom)
    expect(during.status).toBe('running')
    expect(during.status === 'running' && during.previous).toBe(first.status === 'ready' && first.result)
    expect((await settle()).status).toBe('ready')
    // The same worker answers, with the joins it has already made.
    expect(worker.asked).toBe(2)
    expect(worker.started).toHaveLength(1)

    // So does the year on the map.
    const years = periodYears(plan.area.startYear)
    registry.update(shownChoiceAtom, (s) => ({ ...s, year: years[1] }))
    expect((await settle()).status).toBe('ready')
    expect(worker.asked).toBe(3)
    expect(worker.started).toHaveLength(1)
    stop()
    registry.dispose()
    expect(worker.started.every((w) => w.terminated)).toBe(true)
  })

  it('stops a worker still busy with an older plan, and starts another for the newer', async () => {
    const worker = inProcessWorker()
    const plan = samplePlan()
    const { registry, settle, stop } = planner(plan, worker)
    const years = periodYears(plan.area.startYear)
    registry.update(shownChoiceAtom, (s) => ({ ...s, year: years[1] }))
    const ready = await settle()
    expect(ready.status === 'ready' && ready.result.shown.year).toBe(years[1])
    expect(worker.started.map((w) => w.terminated)).toEqual([true, false])
    stop()
  })

  it('drops a few openings’ result as the whole unit’s openings come in', async () => {
    const plan = samplePlan()
    const { registry, settle, stop } = planner(plan, inProcessWorker())
    const few = await settle()
    expect(few.status === 'ready' && few.result.whole).toBe(false)
    const ring = [
      [-124, 53],
      [-121, 53],
      [-121, 55],
      [-124, 55],
      [-124, 53],
    ]
    registry.update(planAtom, (p) => ({
      ...p,
      area: {
        ...p.area,
        unit: { source: 'test', geometry: { type: 'Polygon' as const, coordinates: [ring] } },
        baselineRead: { fromYear: p.area.startYear - 20, marginMetres: 5000, readOn: '2026-12-23' },
      },
      baseline: p.baseline.map((d) => ({ ...d, source: BASELINE_SOURCE_LABELS.cutblocks })),
    }))
    // Their patches are not the unit's, so they are not left up to be held to its targets.
    expect(registry.get(analysisAtom)).toEqual({ status: 'running', previous: undefined })
    const all = await settle()
    expect(all.status === 'ready' && all.result.whole).toBe(true)
    stop()
  })

  it('says why a plan is not ready, and reports the worker’s error with the last result kept', async () => {
    let failing = false
    const worker = inProcessWorker(() => (failing ? 'The engine failed.' : undefined))
    const plan = samplePlan()
    const { registry, settle, stop } = planner({ ...plan, area: { ...plan.area, ndu: '' } }, worker)
    expect(registry.get(analysisAtom)).toEqual({
      status: 'not-ready',
      reason: 'Choose the natural disturbance sub-unit.',
    })
    expect(worker.started).toHaveLength(0)

    registry.update(planAtom, (p) => ({ ...p, area: plan.area }))
    const ready = await settle()
    expect(ready.status).toBe('ready')
    failing = true
    registry.update(shownChoiceAtom, (s) => ({ ...s, year: periodYears(plan.area.startYear)[1] }))
    expect(await settle()).toEqual({ status: 'failed', error: 'The engine failed.' })
    failing = false
    registry.update(shownChoiceAtom, (s) => ({ ...s, year: periodYears(plan.area.startYear)[2] }))
    const again = registry.get(analysisAtom)
    expect(again.status === 'running' && again.previous).toBe(ready.status === 'ready' && ready.result)
    stop()
  })
})
