import { describe, expect, it } from 'vitest'

import { testRegistry } from '@/lib/state/testing'
import { createSampleScene } from '../scene'
import { DEFAULT_ENGINE_RENDER_OPTIONS } from '../engineRenderOptions'
import { figureRendererAtom, packageRecipeIdAtom } from './exportPackage'
import {
  patchedJob,
  queueEngine,
  queuedJobs,
  renderHistoryAtom,
  renderHistoryStoreAtom,
  renderJobsAtom,
  unfinished,
  withoutWaiting,
  type RenderJob,
} from './renders'
import { sceneKeyAtom, sceneValueAtom } from './scene'

const job = (key: string, engine: RenderJob['engine'] = 'worldgen'): RenderJob => ({
  key,
  viewId: key,
  viewName: key,
  engine,
  work: { frames: 1, width: 800, height: 400, samples: 8 },
})

describe('the background render queue', () => {
  it('is one queue that needs one engine at a time: the running job’s, else the next one’s', () => {
    let { jobs } = queuedJobs([], [job('a'), job('b', 'nanite'), job('c')], [])
    expect(queueEngine(jobs)).toMatchObject({ running: null, next: { job: { key: 'a' } }, engine: 'worldgen' })
    jobs = patchedJob(jobs, 'a', { status: 'running' })
    expect(queueEngine(jobs).engine).toBe('worldgen')
    jobs = patchedJob(jobs, 'a', { status: 'done' })
    expect(queueEngine(jobs)).toMatchObject({ next: { job: { key: 'b' } }, engine: 'nanite' })
    // Asked again, a queued job is not queued twice; a failed one is tried again.
    expect(queuedJobs(jobs, [job('b', 'nanite')], []).added).toEqual([])
    jobs = patchedJob(jobs, 'b', { status: 'error', error: 'no answer' })
    const again = queuedJobs(jobs, [job('b', 'nanite')], [])
    expect(again.added).toEqual(['b'])
    expect(again.jobs.filter((entry) => entry.job.key === 'b').map((entry) => entry.status)).toEqual(['waiting'])
    // Cancel drops only what waits; closing the tray keeps only what is left to do.
    const mixed = patchedJob(again.jobs, 'c', { status: 'running' })
    expect(withoutWaiting(mixed).map((entry) => entry.job.key)).toEqual(['a', 'c'])
    expect(unfinished(mixed).map((entry) => entry.job.key)).toEqual(['c', 'b'])
  })

  it('freezes a final job’s render options when it is queued', () => {
    const live = { ...DEFAULT_ENGINE_RENDER_OPTIONS, dissolvePixels: 6 }
    const { jobs } = queuedJobs([], [{ ...job('a'), renderOptions: live }], [])
    live.dissolvePixels = 12
    live.frustumCulling = false
    expect(jobs[0].job.renderOptions).toMatchObject({ dissolvePixels: 6, frustumCulling: true })
    expect(jobs[0].job.renderOptions).not.toBe(live)
  })

  it('keeps this browser’s timed renders through its store', () => {
    let kept: unknown = null
    const registry = testRegistry({
      initialValues: [[renderHistoryStoreAtom, { load: () => [], save: (history: unknown) => (kept = history) }]],
    })
    const timing = {
      engine: 'worldgen' as const,
      at: '2026-12-10T00:00:00.000Z',
      work: job('a').work,
      ms: { start: 1, scene: 2, render: 3, compose: 4 },
    }
    registry.set(renderHistoryAtom, [timing])
    expect(registry.get(renderHistoryAtom)).toEqual([timing])
    expect(kept).toEqual([timing])
    registry.dispose()
  })

  it('never stales the run: renders, their history, the renderer and the recipe leave the scene’s key alone', () => {
    const registry = testRegistry({ initialValues: [[sceneValueAtom, createSampleScene()]] })
    const keys: Array<string | null> = []
    const stop = registry.subscribe(sceneKeyAtom, (key) => keys.push(key), { immediate: true })
    registry.set(renderJobsAtom, queuedJobs([], [job('a'), job('b', 'nanite')], []).jobs)
    registry.set(figureRendererAtom, 'nanite')
    registry.set(packageRecipeIdAtom, 'own:1')
    registry.set(renderHistoryAtom, [])
    expect(keys).toHaveLength(1)
    expect(keys[0]).toBeTruthy()
    stop()
    registry.dispose()
  })
})
