/**
 * Runs skylines in the worker, or on the page's own thread where a worker cannot start. One run at
 * a time: a new one cancels the last, whose tile reads are dropped with it.
 */
import type { PeakSight, SkylinePeak } from '@pgmaps/geo-toolkit/terrain/skyline'
import type { SkylineRequest, SkylineRunner, SkylineUpdate } from './run'

export type SkylineWorkerMessage =
  | { type: 'run'; id: number; request: SkylineRequest; peaks: readonly SkylinePeak[] }
  | { type: 'peaks'; id: number; peaks: readonly SkylinePeak[] }
  | { type: 'cancel'; id: number }

export type SkylineWorkerReply =
  | { type: 'update'; id: number; update: SkylineUpdate }
  | { type: 'peaks'; id: number; peaks: PeakSight[] }
  | { type: 'error'; id: number; message: string }

export interface SkylineListener {
  update(update: SkylineUpdate): void
  peaks(peaks: PeakSight[]): void
  error(message: string): void
}

type WorkerScope = {
  postMessage(message: SkylineWorkerReply, transfer?: Transferable[]): void
}

/** The worker's side: answers messages with a runner. Kept here so both sides of the contract sit together. */
export function serveSkylines(
  runner: SkylineRunner,
  buffers: (update: SkylineUpdate) => ArrayBuffer[],
  scope: WorkerScope,
) {
  let active: { id: number; controller: AbortController } | null = null
  let peaks: readonly SkylinePeak[] = []
  return (message: SkylineWorkerMessage) => {
    if (message.type === 'cancel') {
      if (active?.id === message.id) active.controller.abort()
      return
    }
    if (message.type === 'peaks') {
      peaks = message.peaks
      const sights = active?.id === message.id && runner.peaks(peaks)
      if (sights) scope.postMessage({ type: 'peaks', id: message.id, peaks: sights })
      return
    }
    active?.controller.abort()
    const { id } = message
    const controller = new AbortController()
    active = { id, controller }
    peaks = message.peaks
    runner
      .run(
        message.request,
        () => peaks,
        (update) => {
          // The runner keeps the skyline to judge later peaks on, so what is transferred is a copy.
          const copy = structuredClone(update)
          scope.postMessage({ type: 'update', id, update: copy }, buffers(copy))
        },
        controller.signal,
      )
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        scope.postMessage({ type: 'error', id, message: error instanceof Error ? error.message : String(error) })
        // Drops the tiles still being read for it.
        controller.abort()
      })
  }
}

export interface SkylineClient {
  run(request: SkylineRequest, peaks: readonly SkylinePeak[], listener: SkylineListener): void
  /** New peaks for the run under way or finished. */
  setPeaks(peaks: readonly SkylinePeak[]): void
  cancel(): void
  dispose(): void
}

export function createSkylineClient(
  startWorker: () => Worker,
  /** The page-thread side, loaded only if the worker fails. */
  serveHere: (reply: (message: SkylineWorkerReply) => void) => Promise<(message: SkylineWorkerMessage) => void>,
): SkylineClient {
  let id = 0
  let current: { request: SkylineRequest; peaks: readonly SkylinePeak[]; listener: SkylineListener } | null = null
  let worker: Worker | null = null
  let here: Promise<(message: SkylineWorkerMessage) => void> | null = null
  let disposed = false

  const receive = (reply: SkylineWorkerReply) => {
    if (disposed || reply.id !== id || !current) return
    if (reply.type === 'update') current.listener.update(reply.update)
    else if (reply.type === 'peaks') current.listener.peaks(reply.peaks)
    else current.listener.error(reply.message)
  }
  const send = (message: SkylineWorkerMessage) => {
    if (worker) worker.postMessage(message)
    else
      void (here ??= serveHere(receive)).then(
        (serve) => serve(message),
        (error: unknown) => receive({ type: 'error', id: message.id, message: String(error) }),
      )
  }
  const start = () => {
    if (!current) return
    send({ type: 'run', id: ++id, request: current.request, peaks: current.peaks })
  }
  try {
    worker = startWorker()
    worker.onmessage = (event: MessageEvent<SkylineWorkerReply>) => receive(event.data)
    worker.onerror = () => {
      // It never loaded or it crashed: work out what was asked for on the page instead.
      worker?.terminate()
      worker = null
      if (!disposed) start()
    }
  } catch {
    worker = null
  }
  return {
    run(request, peaks, listener) {
      current = { request, peaks, listener }
      start()
    },
    setPeaks(peaks) {
      if (!current) return
      current.peaks = peaks
      send({ type: 'peaks', id, peaks })
    },
    cancel() {
      if (current) send({ type: 'cancel', id })
      current = null
    },
    dispose() {
      if (current && !worker) send({ type: 'cancel', id })
      disposed = true
      current = null
      worker?.terminate()
      worker = null
    },
  }
}
