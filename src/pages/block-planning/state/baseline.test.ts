import { Atom } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import type { WorkerHandle } from '@/lib/state/worker'
import type { BaselineRead } from '../baselineImport'
import { samplePlan } from '../plan'
import { baselineReadAtom, baselineWorkerAtom, withBaselineRead, type BaselineReadState } from './baseline'
import { planAtom } from './plan'

/** A worker that sends `replies` one by one and records whether it was stopped. */
function scriptedWorker(replies: unknown[], fail?: string) {
  const made: { terminated: boolean }[] = []
  const start = (): WorkerHandle => {
    const entry = { terminated: false }
    made.push(entry)
    const handle: WorkerHandle = {
      onmessage: null,
      onerror: null,
      postMessage: () => {
        if (fail !== undefined) return void setTimeout(() => handle.onerror?.({ message: fail } as ErrorEvent), 1)
        replies.forEach((data, i) =>
          setTimeout(() => !entry.terminated && handle.onmessage?.({ data } as MessageEvent), i + 1),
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

const square = {
  type: 'Polygon' as const,
  coordinates: [
    [
      [-122.5, 54],
      [-122.4, 54],
      [-122.4, 54.1],
      [-122.5, 54],
    ],
  ],
}

function watch(worker: ReturnType<typeof scriptedWorker>) {
  const plan = samplePlan()
  const registry = testRegistry({
    initialValues: [
      [planAtom, plan],
      [baselineWorkerAtom, { start: worker.start }],
    ],
  })
  const seen: string[] = []
  let last: BaselineReadState | null = null
  const stop = registry.subscribe(
    baselineReadAtom,
    (run) => {
      // The last state is announced again when the stream ends (no longer waiting): record changes only.
      const state = run._tag === 'Success' ? (run.value as BaselineReadState) : null
      if (state && state !== last)
        seen.push(state.status === 'unit' || state.status === 'reading' ? state.progress : state.status)
      last = state
    },
    { immediate: true },
  )
  const until = (done: () => boolean) =>
    new Promise<void>((resolve) => {
      const check = () => (done() ? resolve() : setTimeout(check, 2))
      check()
    })
  return { plan, registry, seen, stop, until }
}

describe('the DataBC reads as an atom', () => {
  it('shows each progress line, then takes the unit into the plan', async () => {
    const unit = { source: 'Unit A', geometry: square, polygons: 2, unitIdents: ['A1'] }
    const worker = scriptedWorker([{ progress: 'Reading…' }, { unit }])
    const { registry, seen, stop, until } = watch(worker)
    registry.set(baselineReadAtom, { kind: 'unit', district: 'D', ndu: 'N', readOn: '2026-12-10' })
    await until(() => seen.at(-1) === 'unit-read')
    expect(seen).toEqual(['Asking DataBC for the order’s units…', 'Reading…', 'unit-read'])
    expect(registry.get(planAtom).area.unit).toEqual({ source: 'Unit A', geometry: square })
    expect(worker.made[0].terminated).toBe(true)
    stop()
  })

  it('replaces only what an earlier read added and records the read', async () => {
    const result: BaselineRead = {
      disturbances: [],
      counts: {
        cutblocks: { read: 0, kept: 0, outside: 0, noYear: 0 },
        fires: { read: 0, kept: 0, outside: 0, noYear: 0 },
      },
      fromYear: 2015,
      readOn: '2026-12-10',
      marginMetres: 5000,
    }
    const worker = scriptedWorker([{ progress: 'Cutblocks…' }, { result }])
    const { registry, seen, stop, until } = watch(worker)
    registry.set(baselineReadAtom, {
      kind: 'baseline',
      unit: square,
      sources: ['cutblocks', 'fires'],
      earliestYear: 2015,
      readOn: '2026-12-10',
      marginMetres: 5000,
    })
    await until(() => seen.at(-1) === 'done')
    expect(seen).toEqual(['Asking DataBC…', 'Cutblocks…', 'done'])
    expect(registry.get(planAtom).area.baselineRead).toEqual({
      fromYear: 2015,
      marginMetres: 5000,
      readOn: '2026-12-10',
    })
    stop()
  })

  it('takes a record the plan already holds from an example as the same record', () => {
    const plan = samplePlan()
    const held = { ...plan.baseline[0], dataBcId: 'cut:7', source: 'Consolidated cutblocks (DataBC), record 7' }
    const fresh = { ...plan.baseline[0], dataBcId: 'cut:7', source: 'DataBC consolidated cutblocks, record 7' }
    const counts = { read: 1, kept: 1, outside: 0, noYear: 0 }
    const next = withBaselineRead({ ...plan, baseline: [held, plan.baseline[1]] }, ['cutblocks'], {
      disturbances: [fresh],
      counts: { cutblocks: counts, fires: counts },
      fromYear: 2006,
      readOn: '2026-12-23',
      marginMetres: 5000,
    })
    expect(next.baseline).toHaveLength(2)
    expect(next.baseline.filter((d) => d.dataBcId === 'cut:7').map((d) => d.source)).toEqual([fresh.source])
  })

  it('stops the worker on Cancel and says when it could not start', async () => {
    const slow = scriptedWorker([{ progress: 'Cutblocks…' }])
    const { registry, stop } = watch(slow)
    registry.set(baselineReadAtom, { kind: 'unit', district: 'D', ndu: 'N', readOn: '2026-12-10' })
    registry.set(baselineReadAtom, Atom.Reset)
    expect(slow.made[0].terminated).toBe(true)
    expect(registry.get(baselineReadAtom)._tag).toBe('Initial')
    stop()

    const broken = scriptedWorker([], '')
    const failed = watch(broken)
    failed.registry.set(baselineReadAtom, { kind: 'unit', district: 'D', ndu: 'N', readOn: '2026-12-10' })
    await failed.until(() => failed.seen.at(-1) === 'failed')
    const run = failed.registry.get(baselineReadAtom)
    expect(run._tag === 'Success' && run.value).toEqual({ status: 'failed', error: 'The read could not start.' })
    failed.stop()
  })
})
