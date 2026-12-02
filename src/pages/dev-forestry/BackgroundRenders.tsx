/**
 * Another engine's final renders of saved views, run in the background while the page stays in use: a queue of
 * jobs, one engine page in a small frame (its live picture is the tray's thumbnail, and keeping it on screen keeps
 * the browser from throttling it), the progress of the job running and the time left for the queue
 * (`renderEstimate.ts`). The page supplies what a job does (`run`: build the view's capture scene and ask the
 * engine through the handle this host provides); the host times each phase, records finished renders in this
 * browser's history, and forgets the engine page once the queue is empty, which frees its GPU memory.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Loader2, X } from 'lucide-react'

import { TextButton } from '@/components/ui/text-button'

import type { EngineCaptureHandle } from './ExternalRoadRenderer'
import type { EngineChannel } from './engineChannel'
import { EngineSurface } from './EngineSurface'
import {
  captureTransfer,
  readCaptureProgress,
  readEngineTrace,
  withTraceLine,
  type EngineTraceLine,
} from './engineCapture'
import {
  engineCamera,
  engineEnvironment,
  readEngineMessage,
  roadRendererInfo,
  type EngineEnvironmentChoice,
} from './externalRenderers'
import {
  estimateRender,
  formatRemaining,
  parseRenderHistory,
  queueRemainingMs,
  recordRender,
  remainingMs,
  type RenderEngineId,
  type RenderEstimate,
  type RenderHistory,
  type RenderPhase,
  type RenderWork,
} from './renderEstimate'
import type { ScenePackage } from './scenePackage'
import {
  ACCEPTS_NARROW_ARRAYS,
  ACCEPTS_PACKED_ARRAYS,
  ACCEPTS_SCENE_KEYS,
  engineAccepts,
  packScene,
} from './scenePosting'
import { sceneForEngine } from './sceneComponents'
import { captureForEngine } from './engineRequests'
import {
  ACCEPTS_RENDER_OPTIONS,
  DEFAULT_ENGINE_RENDER_OPTIONS,
  parseEngineRenderOptions,
  type EngineRenderOptions,
} from './engineRenderOptions'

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

/** What a job does with the engine: the host times the phases from the engine's own messages. */
export type RenderRunner = (job: RenderJob, engine: EngineCaptureHandle) => Promise<void>

const HISTORY_KEY = 'pgmaps.forestryVisuals.renderHistory'
/** An engine page that has not said hello by now is not running. */
/**
 * Development only: every queue event (asked, started, scene and request sent, drawn, put back, failed) with its
 * time, on `window.__visualsRenderLog`, so a harness can tell a view drawn twice from one drawn slowly.
 */
function renderLog(event: string, detail: Record<string, unknown> = {}) {
  if (!import.meta.env.DEV || typeof window === 'undefined') return
  const target = window as unknown as { __visualsRenderLog?: Array<Record<string, unknown>> }
  ;(target.__visualsRenderLog ??= []).push({ at: Math.round(performance.now()), event, ...detail })
}

/**
 * The engine's trace (`readEngineTrace`), kept in this browser as each line arrives: a render that kills the tab (the
 * worker shares its process) still leaves the last stage it reached. Diagnostics only, a few kilobytes.
 */
export const ENGINE_TRACE_KEY = 'pgmaps.forestryVisuals.engineTrace'
function keepTraceLine(line: EngineTraceLine) {
  try {
    const kept = JSON.parse(localStorage.getItem(ENGINE_TRACE_KEY) ?? '[]') as EngineTraceLine[]
    localStorage.setItem(ENGINE_TRACE_KEY, JSON.stringify(withTraceLine(Array.isArray(kept) ? kept : [], line)))
  } catch {
    // Storage full or unavailable: the trace is a diagnostic, never worth failing a render over.
  }
}

/**
 * A step of the page's own side of an engine capture (growing the final stand, making and posting the request), kept
 * beside the engine's trace with the page's heap where the browser reports it: a crash between the two sides still
 * names which side and step it was in.
 */
export function tracePageStep(stage: string, detail: Record<string, number | string> = {}) {
  const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
  keepTraceLine({
    at: Date.now(),
    phase: 'page',
    stage,
    ms: null,
    detail: { ...detail, ...(memory ? { heapMB: Math.round(memory.usedJSHeapSize / 1e6) } : {}) },
  })
}

const HELLO_TIMEOUT_MS = 30_000
/** How long the engine page is kept after its last job, while the tray is shown (it holds GPU memory). */
export const ENGINE_IDLE_MS = 5 * 60_000
/** Longest one final capture may take once the scene is ready (the engines' own watchdogs stop sooner). */
const CAPTURE_TIMEOUT_MS = 15 * 60_000
/**
 * What a capture in flight is rejected with when the bridge it was posted through is torn down (its effect re-ran:
 * a hot reload in development, or the engine page changing). The engine's `ready` then reaches the new bridge, which
 * has nothing waiting, so the capture used to sit until `CAPTURE_TIMEOUT_MS`: a job stuck at "building the scene" for
 * 15 min, on a page that had been open long enough to see a reload. The runner puts such a job back in the queue.
 */
export const BRIDGE_RESET = 'The connection to the engine page was reset.'
/** How many times a job is put back after a bridge reset before it fails. */
const RESET_RETRIES = 2
/**
 * An engine that stopped answering: no hello from a cold start, or no reply to a capture. Nanite stopped this way
 * drawing the first frame of a 1.1 million stem stand (2 December 2026), and the job failed with "no answer" until
 * the page was reloaded; the runner now starts the engine again and puts the job back, at most `RESET_RETRIES` times.
 */
export class EngineSilentError extends Error {}

function loadHistory(): RenderHistory {
  try {
    return parseRenderHistory(JSON.parse(window.localStorage.getItem(HISTORY_KEY) ?? '[]'))
  } catch {
    return []
  }
}
function saveHistory(history: RenderHistory) {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(history))
  } catch {
    // Storage may be blocked: the estimates then stay on the library priors.
  }
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = () => {}
  const promise = new Promise<void>((done) => (resolve = done))
  return { promise, resolve }
}

/** The engine's bridge for captures only: scene, environment, a still camera, the capture and its progress. */
function useCaptureBridge(
  channel: EngineChannel | null,
  engine: RenderEngineId | null,
  environment: EngineEnvironmentChoice,
  renderOptions: EngineRenderOptions,
) {
  const helloRef = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null)
  const handleRef = useRef<
    (EngineCaptureHandle & { onProgress: (cb: ((p: { done: number; total: number }) => void) | null) => void }) | null
  >(null)
  const environmentRef = useRef(environment)
  const renderOptionsRef = useRef(renderOptions)
  const postOptionsRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    environmentRef.current = environment
  })
  useEffect(() => {
    renderOptionsRef.current = renderOptions
    postOptionsRef.current?.()
  }, [renderOptions])
  // The hello a cold job waits for exists as soon as an engine is wanted: its worker or frame connects a render
  // later, and the job must not miss the hello by asking before then.
  useEffect(() => {
    if (engine) helloRef.current ??= deferred()
  }, [engine, channel])
  useEffect(() => {
    if (!engine || !channel) return
    const info = roadRendererInfo(engine)
    const hello = (helloRef.current ??= deferred())
    const resolveHello = hello.resolve
    let readyWaiter: (() => void) | null = null
    // What this engine page takes (its hello), and the key of the package it was last sent: a page that says hello
    // again has loaded again and holds nothing.
    let accepts: unknown = null
    let heldKey: string | null = null
    // Sends the capture's package whole, for an engine that answers a key with "scene needed".
    let sendWhole: ((key: unknown) => void) | null = null
    let progress: ((p: { done: number; total: number }) => void) | null = null
    const replies = new Map<string, (data: unknown) => void>()
    let failure: ((message: string) => void) | null = null
    // The capture in flight, to reject when this bridge is torn down rather than leave it waiting.
    let abandon: (() => void) | null = null
    // A handle taken before the bridge was torn down must not post into a bridge nothing listens to any more.
    let closed = false
    const post = channel.post
    const postOptions = () => {
      if (engineAccepts(accepts, ACCEPTS_RENDER_OPTIONS))
        post({ type: 'pgmaps-render-options', options: renderOptionsRef.current })
    }
    postOptionsRef.current = postOptions
    const onMessage = (message: unknown) => {
      const raw = message as { type?: unknown; id?: unknown } | null
      if (raw?.type === 'pgmaps-engine-capture' && typeof raw.id === 'string') {
        const reply = replies.get(raw.id)
        replies.delete(raw.id)
        reply?.(raw)
        return
      }
      const line = readEngineTrace(message)
      if (line) {
        keepTraceLine(line)
        renderLog('trace', line)
        return
      }
      const step = readCaptureProgress(message)
      if (step) {
        if (replies.has(step.id)) progress?.(step)
        return
      }
      const data = readEngineMessage(message)
      if (data?.type === 'pgmaps-engine-hello') {
        accepts = data.accepts
        heldKey = null
        postOptions()
        resolveHello()
      } else if (data?.type === 'pgmaps-engine-scene-needed') sendWhole?.(data.key)
      else if (data?.type === 'pgmaps-engine-ready') readyWaiter?.()
      else if (data?.type === 'pgmaps-engine-error') failure?.(data.message ?? 'The engine stopped.')
    }
    const unlisten = channel.listen(onMessage)
    const capture: EngineCaptureHandle['capture'] = (
      scene: ScenePackage,
      makeRequest,
      options = DEFAULT_ENGINE_RENDER_OPTIONS,
    ) =>
      new Promise((resolve, reject) => {
        if (closed) {
          reject(new Error(BRIDGE_RESET))
          return
        }
        let id: string | null = null
        let finished = false
        const timer = window.setTimeout(() => {
          finished = true
          readyWaiter = null
          if (id) replies.delete(id)
          reject(
            new EngineSilentError(`${info.label} did not finish the render in ${CAPTURE_TIMEOUT_MS / 60_000} min.`),
          )
        }, CAPTURE_TIMEOUT_MS)
        failure = (message) => {
          finished = true
          readyWaiter = null
          if (id) replies.delete(id)
          window.clearTimeout(timer)
          abandon = null
          reject(new Error(`${info.label}: ${message}`))
        }
        abandon = () => {
          finished = true
          window.clearTimeout(timer)
          reject(new Error(BRIDGE_RESET))
        }
        readyWaiter = () => {
          readyWaiter = null
          renderLog('ready')
          // The request may still be waiting on the frame's stand, grown while the engine built the scene.
          Promise.resolve()
            .then(() => makeRequest(scene, options))
            .then(
              (request) => {
                if (closed || finished) return
                request = captureForEngine(request, accepts, options)
                id = request.id
                replies.set(request.id, (data) => {
                  finished = true
                  window.clearTimeout(timer)
                  failure = null
                  abandon = null
                  resolve(data)
                })
                renderLog('request', { id: request.id })
                const standStems =
                  (request as { final?: { stand?: { count?: number } | null } }).final?.stand?.count ?? 0
                tracePageStep('post-request', { standStems })
                post(request, captureTransfer(request))
                tracePageStep('posted-request')
              },
              (error: unknown) => {
                finished = true
                window.clearTimeout(timer)
                failure = null
                abandon = null
                reject(error instanceof Error ? error : new Error(String(error)))
              },
            )
        }
        post(engineEnvironment(environmentRef.current, scene.origin, new Date()))
        // The package's numbers go as buffers handed over, not copied, and a page that still draws this very
        // package is sent its key alone (`scenePosting.ts`); an engine that takes neither gets the plain package.
        const compatible = sceneForEngine(scene, accepts)
        const packed = engineAccepts(accepts, ACCEPTS_PACKED_ARRAYS)
          ? packScene(compatible, { narrow: engineAccepts(accepts, ACCEPTS_NARROW_ARRAYS) })
          : null
        const keyOnly = packed !== null && engineAccepts(accepts, ACCEPTS_SCENE_KEYS) && heldKey === packed.key
        renderLog('scene', {
          stems: scene.trees?.count ?? null,
          water: scene.water?.length ?? 0,
          sent: keyOnly ? 'key' : packed ? 'packed' : 'plain',
        })
        if (!packed) post({ type: 'pgmaps-scene', scene: compatible })
        else {
          const whole = () => {
            sendWhole = null
            post({ type: 'pgmaps-scene', scene: packed.scene, key: packed.key }, packed.transfer)
          }
          heldKey = packed.key
          if (keyOnly) {
            sendWhole = (key) => {
              if (key !== packed.key) return
              renderLog('scene', { sent: 'packed', asked: true })
              whole()
            }
            post({ type: 'pgmaps-scene', key: packed.key })
          } else whole()
        }
        // A still camera at the package's eye: the engine's live picture in the tray. The capture sets its own.
        const eye = { lng: scene.origin.lng, lat: scene.origin.lat, elevationMeters: scene.camera.position[2] }
        post(
          engineCamera(scene.origin, eye, {
            bearingDegrees: scene.camera.bearingDegrees ?? 0,
            pitchDegrees: 0,
            verticalFovDegrees: 40,
            viewport: { width: 224, height: 126, pixelRatio: 1 },
          }),
        )
      })
    handleRef.current = {
      renderer: engine,
      label: info.label,
      capture,
      onProgress: (cb) => (progress = cb),
    }
    return () => {
      closed = true
      unlisten()
      abandon?.()
      abandon = null
      replies.clear()
      readyWaiter = null
      sendWhole = null
      handleRef.current = null
      postOptionsRef.current = null
      // A restart (`restartEngine`) has already put a new hello in its place for the next page to answer.
      if (helloRef.current === hello) helloRef.current = null
    }
  }, [engine, channel])
  return { helloRef, handleRef }
}

export function useBackgroundRenders(input: {
  urlFor: (engine: RenderEngineId) => string | null
  environment: EngineEnvironmentChoice
  renderOptions?: Record<RenderEngineId, EngineRenderOptions>
  run: RenderRunner
}) {
  const [jobs, setJobs] = useState<RenderJobState[]>([])
  const [history, setHistory] = useState<RenderHistory>(loadHistory)
  const [, setTick] = useState(0)
  const running = jobs.find((entry) => entry.status === 'running') ?? null
  const next = jobs.find((entry) => entry.status === 'waiting') ?? null
  // The engine page lives while its jobs do: the running one's, else the next one's. After the last job it stays for
  // `ENGINE_IDLE_MS` while the tray is still shown, so a second export a moment later finds it running, its
  // pipelines compiled and its tree models grown (a cold page cost 1.5 s on a quiet machine and 10-15 s on a busy one).
  const [lingering, setLingering] = useState<RenderEngineId | null>(null)
  const queued = running?.job.engine ?? next?.job.engine ?? null
  useEffect(() => {
    if (queued) {
      setLingering(queued)
      return
    }
    const timer = window.setTimeout(() => setLingering(null), ENGINE_IDLE_MS)
    return () => window.clearTimeout(timer)
  }, [queued])
  const engine = queued ?? (jobs.length ? lingering : null)
  // Bumped by `restartEngine`: the engine's surface is keyed to it, so a new one replaces the old (and its memory).
  const [generation, setGeneration] = useState(0)
  // A worker on its own thread, or a page on a site of its own (`EngineSurface`): its long scripts never freeze the page.
  const url = engine ? input.urlFor(engine) : null
  const [channel, setChannel] = useState<EngineChannel | null>(null)
  const { helloRef, handleRef } = useCaptureBridge(
    channel,
    engine,
    input.environment,
    (engine ? input.renderOptions?.[engine] : null) ?? DEFAULT_ENGINE_RENDER_OPTIONS,
  )
  const runRef = useRef(input.run)
  useEffect(() => {
    runRef.current = input.run
  })
  const warmEngine = useRef<RenderEngineId | null>(null)
  // Bridge resets per job key: a job is put back after one, at most `RESET_RETRIES` times.
  const resets = useRef(new Map<string, number>())
  const historyRef = useRef(history)
  useEffect(() => {
    historyRef.current = history
  }, [history])

  const update = (key: string, patch: Partial<RenderJobState>) =>
    setJobs((current) => current.map((entry) => (entry.job.key === key ? { ...entry, ...patch } : entry)))

  // One job at a time, in order.
  const busy = useRef(false)
  // A restart asked for while a job runs waits for it to settle (`restartEngine`).
  const restartPending = useRef(false)
  const applyRestart = useCallback(() => {
    restartPending.current = false
    warmEngine.current = null
    // The next job is cold: it waits for this hello, which only the new engine's bridge resolves (the old bridge's
    // cleanup leaves it in place).
    helloRef.current = deferred()
    renderLog('restart')
    setGeneration((current) => current + 1)
  }, [helloRef])
  /**
   * Starts the engine again before the next job: the worker or page goes, with every scene it still holds, and a new
   * one says hello before the next job is sent. Asked between places of a capture batch, so one place's scene and
   * stand never stay alive while the next place's are built. Nothing queued is dropped: the waiting jobs run on the new
   * engine. Asked while a job runs, it waits for that job to settle.
   */
  const restartEngine = useCallback(() => {
    if (busy.current) restartPending.current = true
    else applyRestart()
  }, [applyRestart])
  useEffect(() => {
    if (busy.current || running || !next || !url) return
    busy.current = true
    const job = next.job
    const cold = warmEngine.current !== job.engine
    const started = Date.now()
    const marks: Partial<Record<RenderPhase, number>> = {}
    const enter = (phase: RenderPhase) => {
      marks[phase] = Date.now()
      update(job.key, { phase, phaseAt: marks[phase]! })
    }
    renderLog('start', { key: job.key, cold })
    update(job.key, {
      status: 'running',
      startedAt: started,
      estimate: estimateRender(job.engine, job.work, historyRef.current, cold),
    })
    enter(cold ? 'start' : 'scene')
    void (async () => {
      try {
        if (cold) {
          const hello = helloRef.current?.promise
          const waited = await Promise.race([
            hello?.then(() => 'hello' as const),
            new Promise<'timeout'>((resolve) => window.setTimeout(() => resolve('timeout'), HELLO_TIMEOUT_MS)),
          ])
          if (waited !== 'hello')
            throw new EngineSilentError(`no answer from ${roadRendererInfo(job.engine).label}. Is its page running?`)
          warmEngine.current = job.engine
          enter('scene')
        }
        const handle = handleRef.current
        if (!handle) throw new Error('The engine page closed.')
        let firstStepAt: number | null = null
        handle.onProgress((step) => {
          firstStepAt ??= Date.now()
          update(job.key, { steps: { done: step.done, total: step.total, firstAt: firstStepAt } })
        })
        // The bridge sends the request once the engine's scene is ready: the render phase starts there.
        const wrapped: EngineCaptureHandle = {
          ...handle,
          capture: (scene, make, options = job.renderOptions) =>
            handle
              .capture(
                scene,
                (pkg, frozenOptions) => {
                  enter('render')
                  return make(pkg, frozenOptions)
                },
                options,
              )
              .then((reply) => {
                // The engine has answered: what is left is reading its frames back into the figure.
                enter('compose')
                return reply
              }),
        }
        await runRef.current(job, wrapped)
        handle.onProgress(null)
        const end = Date.now()
        const at = (phase: RenderPhase) => marks[phase] ?? null
        const span = (from: RenderPhase, to: RenderPhase | null) => {
          const a = at(from)
          if (a === null) return 0
          const b = to ? (at(to) ?? end) : end
          return Math.max(0, b - a)
        }
        const timing = {
          engine: job.engine,
          at: new Date(end).toISOString(),
          work: job.work,
          ms: {
            start: span('start', 'scene'),
            scene: span('scene', 'render'),
            render: span('render', 'compose'),
            compose: span('compose', null),
          },
        }
        const nextHistory = recordRender(historyRef.current, timing)
        saveHistory(nextHistory)
        setHistory(nextHistory)
        renderLog('done', { key: job.key, ms: timing.ms })
        update(job.key, { status: 'done', phase: null })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const reset = resets.current.get(job.key) ?? 0
        const silent = error instanceof EngineSilentError
        renderLog(message === BRIDGE_RESET ? 'reset' : silent ? 'silent' : 'error', { key: job.key, message })
        if ((message === BRIDGE_RESET || silent) && reset < RESET_RETRIES) {
          // Drawn again from the start on the new bridge: the engine page itself is still loaded and warm. An engine
          // that stopped answering is not: it is started again first (`finally`), with every scene it held.
          resets.current.set(job.key, reset + 1)
          if (silent) restartPending.current = true
          update(job.key, { status: 'waiting', phase: null, startedAt: null, phaseAt: null, steps: null })
        } else {
          update(job.key, { status: 'error', error: message })
          warmEngine.current = null
        }
      } finally {
        busy.current = false
        if (restartPending.current) applyRestart()
      }
    })()
  }, [running, next, url, helloRef, handleRef, applyRestart])

  // A queue with nothing left to run lets the engine page go (and with it the GPU memory it holds).
  useEffect(() => {
    if (!engine) warmEngine.current = null
  }, [engine])

  // The time left is re-read once a second while anything runs.
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(timer)
  }, [running])

  const enqueue = useCallback((add: RenderJob[]) => {
    setJobs((current) => {
      const keys = new Set(current.filter((entry) => entry.status !== 'error').map((entry) => entry.job.key))
      const fresh = add.filter((job) => !keys.has(job.key))
      if (fresh.length) renderLog('asked', { keys: fresh.map((job) => job.key) })
      return [
        // A failed job asked again is tried again.
        ...current.filter((entry) => !(entry.status === 'error' && fresh.some((job) => job.key === entry.job.key))),
        ...fresh.map(
          (job): RenderJobState => ({
            job: {
              ...job,
              ...(job.renderOptions ? { renderOptions: parseEngineRenderOptions(job.renderOptions) } : {}),
            },
            status: 'waiting',
            phase: null,
            estimate: estimateRender(job.engine, job.work, historyRef.current, false),
            startedAt: null,
            phaseAt: null,
            steps: null,
            error: null,
          }),
        ),
      ]
    })
  }, [])
  /** Drops the waiting jobs; the running one finishes (an engine cannot be stopped mid-frame). */
  const cancel = useCallback(() => setJobs((current) => current.filter((entry) => entry.status !== 'waiting')), [])
  const clearFinished = useCallback(
    () => setJobs((current) => current.filter((entry) => entry.status === 'waiting' || entry.status === 'running')),
    [],
  )

  const now = Date.now()
  const runningLeft =
    running && running.phase && running.startedAt !== null
      ? remainingMs(running.estimate, {
          phase: running.phase,
          elapsedMs: now - running.startedAt,
          phaseElapsedMs: now - (running.phaseAt ?? running.startedAt),
          steps: running.steps
            ? { done: running.steps.done, total: running.steps.total, sinceFirstMs: now - running.steps.firstAt }
            : null,
        })
      : null
  const waiting = jobs.filter((entry) => entry.status === 'waiting')
  const leftMs =
    running || waiting.length
      ? queueRemainingMs(
          runningLeft,
          waiting.map((entry) => entry.estimate),
        )
      : null
  const status = useMemo(
    () => ({
      running: !!(running || waiting.length),
      done: jobs.filter((entry) => entry.status === 'done').length,
      total: jobs.length,
      failed: jobs.filter((entry) => entry.status === 'error'),
      leftMs,
      basis: (running ?? waiting[0])?.estimate.basis ?? null,
    }),
    [jobs, running, waiting, leftMs],
  )

  const label = engine ? roadRendererInfo(engine).label : null
  const phaseText: Record<RenderPhase, string> = {
    start: `starting ${label}`,
    scene: 'building the scene and the frame’s stand',
    render: running?.steps ? `rendering, step ${running.steps.done} of ${running.steps.total}` : 'rendering',
    compose: 'composing the figure',
  }
  const tray: ReactNode =
    jobs.length > 0 ? (
      <div
        role="status"
        data-testid="background-renders"
        className="fixed right-3 bottom-3 z-50 grid w-[15rem] gap-1.5 rounded-lg border bg-background/95 p-2 text-xs shadow-lg"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium">
            {status.running
              ? `Rendering ${status.done + 1} of ${status.total}`
              : `${status.done} of ${status.total} rendered`}
          </span>
          {!status.running && (
            <button type="button" aria-label="Close" onClick={clearFinished} className="text-muted-foreground">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        {url && engine && (
          <EngineSurface
            key={`${engine} ${url} ${generation}`}
            url={url}
            title={`Background renders by ${label}`}
            onConnect={setChannel}
            className="aspect-video w-full rounded-md bg-muted"
          />
        )}
        {running && (
          <>
            <span className="truncate text-muted-foreground">
              {running.job.viewName}: {running.phase ? phaseText[running.phase] : 'waiting'}
            </span>
            <div className="h-1.5 overflow-hidden rounded-sm bg-muted" aria-hidden="true">
              <div
                className="h-full bg-primary transition-[width]"
                style={{
                  width: `${Math.round(
                    100 *
                      Math.min(
                        1,
                        (Date.now() - (running.startedAt ?? Date.now())) /
                          Math.max(1, Date.now() - (running.startedAt ?? Date.now()) + (runningLeft ?? 0)),
                      ),
                  )}%`,
                }}
              />
            </div>
          </>
        )}
        {status.leftMs !== null && (
          <span className="flex items-center gap-1">
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            {formatRemaining(status.leftMs)} left
            <span className="text-muted-foreground">
              ({status.basis === 'measured' ? 'from your renders' : 'first estimate'})
            </span>
          </span>
        )}
        {status.failed.map((entry) => (
          <span key={entry.job.key} className="text-danger">
            {entry.job.viewName}: {entry.error}
          </span>
        ))}
        {status.running && waiting.length > 0 && <TextButton onClick={cancel}>Cancel the rest</TextButton>}
      </div>
    ) : null

  return { jobs, enqueue, cancel, restartEngine, status, tray, history }
}
