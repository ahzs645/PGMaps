import { Atom } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { runCastor } from '@/features/forestry-castor/engine'
import { castorConfig, createExampleProject } from '@/features/forestry-castor/inputs'
import type { CastorResult } from '@/features/forestry-castor/types'
import { testRegistry } from '@/lib/state/testing'
import type { WorkerHandle } from '@/lib/state/worker'
import { castorChunks } from '../chunks'
import type { CastorResponse } from '../protocol'
import { castorReportAtom, castorReportBuilderAtom, type CastorReportState } from './report'
import {
  castorRunAtom,
  castorWorkerAtom,
  restingAfterChange,
  INPUTS_CHANGED,
  type CastorSimulationState,
} from './simulation'

/** A worker that sends `replies` one by one and records whether it was stopped. */
function scriptedWorker(replies: CastorResponse[], fail?: string) {
  const made: { terminated: boolean }[] = []
  const start = (): WorkerHandle => {
    const entry = { terminated: false }
    made.push(entry)
    const handle: WorkerHandle = {
      onmessage: null,
      onerror: null,
      postMessage: () => {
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

function watch<S>(registry: ReturnType<typeof testRegistry>, atom: Atom.Atom<{ _tag: string; value?: unknown }>) {
  let last: S | null = null
  const seen: S[] = []
  const stop = registry.subscribe(
    atom,
    (run) => {
      const state = run._tag === 'Success' ? (run.value as S) : null
      if (state && state !== last) seen.push(state)
      last = state
    },
    { immediate: true },
  )
  return { seen, stop, last: () => last }
}

const project = createExampleProject()
const config = { ...castorConfig(project), periods: 2 }

describe('the Castor run as an atom', () => {
  it('reassembles the chunked result exactly and stops the worker', async () => {
    const result: CastorResult = runCastor(project, config)
    const chunks = [...castorChunks('result', structuredClone(result))].map(({ chunk }) => chunk)
    const worker = scriptedWorker([
      { id: 0, type: 'progress', progress: { phase: 'simulation', completed: 1, total: 2, message: 'one' } },
      ...chunks.map((chunk): CastorResponse => ({ id: 0, type: 'chunk', chunk })),
      { id: 0, type: 'complete', elapsedMs: 5 },
    ])
    const registry = testRegistry({ initialValues: [[castorWorkerAtom, { start: worker.start }]] })
    const run = watch<CastorSimulationState>(registry, castorRunAtom)
    registry.set(castorRunAtom, { project, config })
    await until(() => run.last()?.status === 'complete')
    expect(run.seen.map((s) => s.status)).toEqual(['running', 'running', 'complete'])
    const done = run.last() as Extract<CastorSimulationState, { status: 'complete' }>
    expect(done.result).toEqual(result)
    expect(done.elapsedMs).toBe(5)
    await until(() => worker.made[0].terminated)
    run.stop()
  })

  it('a chunk out of order ends the run with its error and stops the worker', async () => {
    const worker = scriptedWorker([
      { id: 0, type: 'chunk', chunk: { kind: 'items', target: 'result', key: 'x', items: [] } },
      { id: 0, type: 'complete', elapsedMs: 5 },
    ])
    const registry = testRegistry({ initialValues: [[castorWorkerAtom, { start: worker.start }]] })
    const run = watch<CastorSimulationState>(registry, castorRunAtom)
    registry.set(castorRunAtom, { project, config })
    await until(() => run.last()?.status === 'error')
    expect(run.last()).toEqual({ status: 'error', message: 'Scenario data arrived out of order.' })
    expect(worker.made[0].terminated).toBe(true)
    run.stop()
  })

  it('a worker that fails reads as the page’s message', async () => {
    const worker = scriptedWorker([], '')
    const registry = testRegistry({ initialValues: [[castorWorkerAtom, { start: worker.start }]] })
    const run = watch<CastorSimulationState>(registry, castorRunAtom)
    registry.set(castorRunAtom, { project, config })
    await until(() => run.last()?.status === 'error')
    expect(run.last()).toMatchObject({ message: expect.stringContaining('could not complete') })
    run.stop()
  })

  it('a newer run, Cancel and the registry going terminate the worker', async () => {
    const worker = scriptedWorker([])
    const registry = testRegistry({ initialValues: [[castorWorkerAtom, { start: worker.start }]] })
    const run = watch<CastorSimulationState>(registry, castorRunAtom)
    registry.set(castorRunAtom, { project, config })
    registry.set(castorRunAtom, { project, config })
    expect(worker.made.map((w) => w.terminated)).toEqual([true, false])
    registry.set(castorRunAtom, Atom.Reset)
    expect(worker.made[1].terminated).toBe(true)
    registry.set(castorRunAtom, { project, config })
    registry.dispose()
    expect(worker.made[2].terminated).toBe(true)
    run.stop()
  })

  it('says the inputs changed only after a run', () => {
    expect(restingAfterChange({ status: 'idle', message: 'kept' })).toEqual({ status: 'idle', message: 'kept' })
    expect(restingAfterChange({ status: 'error', message: 'x' })).toEqual({ status: 'idle', message: INPUTS_CHANGED })
  })
})

describe('the Castor report as an atom', () => {
  const result = {} as CastorResult

  it('reports progress, delivers the bundle once and ends done', async () => {
    const delivered: unknown[] = []
    const registry = testRegistry({
      initialValues: [
        [
          castorReportBuilderAtom,
          {
            build: async (_p: unknown, _r: unknown, { onProgress }: { onProgress: (p: unknown) => void }) => {
              onProgress({ message: 'Zipping', fraction: 0.5 })
              await new Promise((resolve) => setTimeout(resolve, 2))
              return 'zip'
            },
          },
        ],
      ],
    })
    const report = watch<CastorReportState>(registry, castorReportAtom)
    registry.set(castorReportAtom, {
      project,
      result,
      rasterFormat: 'deflate' as never,
      deliver: (b) => delivered.push(b),
    })
    await until(() => report.last()?.status === 'done')
    expect(report.seen.map((s) => (s.status === 'building' ? s.progress.message : s.status))).toEqual([
      'Preparing reports…',
      'Zipping',
      'done',
    ])
    expect(delivered).toEqual(['zip'])
    report.stop()
  })

  it('a failure reads as its message; Cancel aborts the build and delivers nothing', async () => {
    const failing = testRegistry({
      initialValues: [[castorReportBuilderAtom, { build: () => Promise.reject(Error('Too large.')) }]],
    })
    const a = watch<CastorReportState>(failing, castorReportAtom)
    failing.set(castorReportAtom, { project, result, rasterFormat: 'deflate' as never, deliver: () => {} })
    await until(() => a.last()?.status === 'failed')
    expect(a.last()).toEqual({ status: 'failed', error: 'Too large.' })
    a.stop()

    const signals: AbortSignal[] = []
    const delivered: unknown[] = []
    const slow = testRegistry({
      initialValues: [
        [
          castorReportBuilderAtom,
          {
            build: (_p: unknown, _r: unknown, { signal }: { signal: AbortSignal }) => {
              signals.push(signal)
              return new Promise((resolve) => setTimeout(() => resolve('late'), 20))
            },
          },
        ],
      ],
    })
    const b = watch<CastorReportState>(slow, castorReportAtom)
    slow.set(castorReportAtom, { project, result, rasterFormat: 'deflate' as never, deliver: (x) => delivered.push(x) })
    await until(() => signals.length === 1)
    slow.set(castorReportAtom, Atom.Reset)
    expect(signals[0].aborted).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(delivered).toEqual([])
    b.stop()
  })
})
