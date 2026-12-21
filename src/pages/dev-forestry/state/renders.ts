/**
 * The background render queue's state (`docs/forestry-visual-quality.md`, **Figures drawn by another engine, in the
 * background**): the jobs, in order, and this browser's history of timed renders (`renderEstimate.ts`). The runner
 * that sends a job to the engine, the engine's bridge and the tray stay in `BackgroundRenders.tsx`; the channel, its
 * messages and the scene package are untouched.
 *
 * - One queue: every job is in `renderJobsAtom`, run one at a time in order, and the engine the tray holds is the
 *   running job's, else the next one's (`queueEngine`), so one engine is up at a time.
 * - A final job's render options are a copy taken when it is queued (`queuedJobs`): changing live quality afterwards
 *   does not change a queued image.
 * - Queueing is a plain write: the page never waits on a render.
 * - None of this is the scene or the run's input: a render, a renderer or an option never stales the run.
 *
 * Portable: the history's store comes from `renderHistoryStoreAtom`, given by `state/web.ts`.
 */
import { Atom } from 'effect/reactivity'

import type { EngineEnvironmentChoice } from '../externalRenderers'
import { parseEngineRenderOptions, type EngineRenderOptions } from '../engineRenderOptions'
import {
  estimateRender,
  type RenderEngineId,
  type RenderEstimate,
  type RenderHistory,
  type RenderPhase,
  type RenderWork,
} from '../renderEstimate'

export type RenderJob = {
  /** Unique per view, engine and scene: a finished render is kept under it. */
  key: string
  viewId: string
  viewName: string
  engine: RenderEngineId
  /**
   * `before`: the view drawn again in its framing with the proposal's blocks not harvested, a VIA report's before
   * picture by the same engine as its after (the scene package and stand are built before harvest; the engines draw
   * what the package holds). Absent: the view's figure, in the harvest phase it was saved in.
   */
  phase?: 'before'
  work: RenderWork
  /** Frozen when enqueued; changing live quality does not alter a queued final image. */
  renderOptions?: EngineRenderOptions
  /** Keep the lighting used by the figure cache key, even if the live view changes. */
  environment?: EngineEnvironmentChoice
}

export type RenderJobState = {
  job: RenderJob
  status: 'waiting' | 'running' | 'done' | 'error'
  phase: RenderPhase | null
  estimate: RenderEstimate
  startedAt: number | null
  phaseAt: number | null
  steps: { done: number; total: number; firstAt: number } | null
  error: string | null
}

/** The queue, in order. */
export const renderJobsAtom = Atom.make<readonly RenderJobState[]>([]).pipe(
  Atom.keepAlive,
  Atom.withLabel('visual-quality:render-jobs'),
)

/** Where this browser's timed renders are kept: localStorage in `state/web.ts`, nothing by default. */
export type RenderHistoryStore = { load: () => RenderHistory; save: (history: RenderHistory) => void }

export const renderHistoryStoreAtom = Atom.make<RenderHistoryStore>({ load: () => [], save: () => {} }).pipe(
  Atom.keepAlive,
  Atom.withLabel('visual-quality:render-history-store'),
)

/** This browser's timed renders, read once from its store; a write is kept there too. */
export const renderHistoryAtom = Atom.writable(
  (get) => get(renderHistoryStoreAtom).load(),
  (ctx, history: RenderHistory) => {
    ctx.get(renderHistoryStoreAtom).save(history)
    ctx.setSelf(history)
  },
).pipe(Atom.keepAlive, Atom.withLabel('visual-quality:render-history'))

/** The job running, the next to run, and the engine the queue needs up: the running job's, else the next one's. */
export function queueEngine(jobs: readonly RenderJobState[]) {
  const running = jobs.find((entry) => entry.status === 'running') ?? null
  const next = jobs.find((entry) => entry.status === 'waiting') ?? null
  return { running, next, engine: running?.job.engine ?? next?.job.engine ?? null }
}

/**
 * The queue with `add` appended: a job already queued (and not failed) is not queued twice, a failed one asked again
 * is tried again, and each new job's render options are a copy, frozen now. Answers the queue and the keys added.
 */
export function queuedJobs(
  current: readonly RenderJobState[],
  add: readonly RenderJob[],
  history: RenderHistory,
): { jobs: readonly RenderJobState[]; added: string[] } {
  const keys = new Set(current.filter((entry) => entry.status !== 'error').map((entry) => entry.job.key))
  const fresh = add.filter((job) => !keys.has(job.key))
  if (!fresh.length) return { jobs: current, added: [] }
  return {
    jobs: [
      ...current.filter((entry) => !(entry.status === 'error' && fresh.some((job) => job.key === entry.job.key))),
      ...fresh.map(
        (job): RenderJobState => ({
          job: {
            ...job,
            ...(job.environment ? { environment: { ...job.environment } } : {}),
            ...(job.renderOptions ? { renderOptions: parseEngineRenderOptions(job.renderOptions) } : {}),
          },
          status: 'waiting',
          phase: null,
          estimate: estimateRender(job.engine, job.work, history, false),
          startedAt: null,
          phaseAt: null,
          steps: null,
          error: null,
        }),
      ),
    ],
    added: fresh.map((job) => job.key),
  }
}

/** One job changed. */
export const patchedJob = (
  current: readonly RenderJobState[],
  key: string,
  patch: Partial<RenderJobState>,
): readonly RenderJobState[] => current.map((entry) => (entry.job.key === key ? { ...entry, ...patch } : entry))

/** Cancel: the waiting jobs go; the running one finishes (an engine cannot be stopped mid-frame). */
export const withoutWaiting = (current: readonly RenderJobState[]) =>
  current.filter((entry) => entry.status !== 'waiting')

/** The tray closed: only the jobs still to do stay. */
export const unfinished = (current: readonly RenderJobState[]) =>
  current.filter((entry) => entry.status === 'waiting' || entry.status === 'running')
