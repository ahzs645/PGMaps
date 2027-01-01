/**
 * The line to an engine (`catalogue.ts`), whichever way it runs: a page in a frame, or a worker PGMaps starts itself.
 * Both speak the same `pgmaps-engine` messages; a page talks to the engine through an `EngineSession`
 * (`engineSession.ts`) over this channel and never touches the frame or the worker. Where the engine draws is
 * `EngineSurface` (`src/components/ui/engine-surface.tsx`). Browser-only, but `separateSiteUrl` is DOM-free.
 */

import type { WarmScene } from './liveScene'

export type EngineChannel = {
  /** A message to the engine, its buffers handed over. */
  post: (data: unknown, transfer?: Transferable[]) => void
  /**
   * Every message from the engine; returns the unsubscribe. Messages that came before anything listened (an engine's
   * hello can beat the bridge's first render) are handed to the first listener.
   */
  listen: (handler: (data: unknown) => void) => () => void
}

/** A running engine: its channel, and what stops it and lets go of its frame or worker. */
export type EngineConnection = { channel: EngineChannel; dispose: () => void }

/** Listeners, and what arrived before the first. */
function listeners() {
  const handlers = new Set<(data: unknown) => void>()
  let early: unknown[] | null = []
  return {
    emit: (data: unknown) => {
      if (early) early.push(data)
      else handlers.forEach((handler) => handler(data))
    },
    listen: (handler: (data: unknown) => void) => {
      handlers.add(handler)
      const held = early ?? []
      early = null
      held.forEach((data) => handler(data))
      return () => {
        handlers.delete(handler)
      }
    },
    clear: () => {
      handlers.clear()
      early = []
    },
  }
}

/**
 * The engine's address on a different site from the page, so the browser draws it in its own process. A same-site
 * frame shares the page's main thread: an engine building a scene or a final frame (tens of seconds of script) then
 * freezes PGMaps for as long. Development serves both on the loopback address, which is one site to the browser
 * whatever the port, so the other loopback name is used (`127.0.0.1` and `localhost` are separate sites and reach
 * the same server). Any other same-site engine stays as it is, with `shared` saying so.
 */
export function separateSiteUrl(url: string, pageHref: string): { url: string; shared: boolean } {
  const engine = new URL(url, pageHref)
  const page = new URL(pageHref)
  const loopback = ['127.0.0.1', 'localhost']
  if (engine.hostname !== page.hostname) {
    // Different hosts can still be one site (a.example.org and b.example.org); loopback names never are.
    const site = (host: string) => (loopback.includes(host) ? host : host.split('.').slice(-2).join('.'))
    return { url: engine.href, shared: site(engine.hostname) === site(page.hostname) }
  }
  if (!loopback.includes(engine.hostname)) return { url: engine.href, shared: true }
  engine.hostname = engine.hostname === 'localhost' ? '127.0.0.1' : 'localhost'
  return { url: engine.href, shared: false }
}

/** An engine page in `frame`: messages only from that frame's window and its origin. */
export function connectFrame(frame: HTMLIFrameElement, origin: string): EngineConnection {
  const out = listeners()
  const onMessage = (event: MessageEvent) => {
    if (event.source !== frame.contentWindow || event.origin !== origin) return
    out.emit(event.data)
  }
  window.addEventListener('message', onMessage)
  return {
    channel: {
      post: (data, transfer = []) => frame.contentWindow?.postMessage(data, { targetOrigin: origin, transfer }),
      listen: out.listen,
    },
    dispose: () => {
      window.removeEventListener('message', onMessage)
      out.clear()
    },
  }
}

/** An engine's worker with its canvas already handed over, wherever the canvas is. */
type Launched = { worker: Worker; canvas: HTMLCanvasElement; out: ReturnType<typeof listeners> }
type HeldEngine = Launched & { release: () => void; timer: ReturnType<typeof setTimeout> }
const held = new Map<string, HeldEngine>()
/** How long an engine started early is kept for a page that never asks for it. */
const HOLD_MS = 60_000

const absoluteUrl = (url: string) => new URL(url, window.location.href).href
type Viewport = { width: number; height: number; pixelRatio: number }
const viewportOf = (width: number, height: number): Viewport => ({
  width: Math.max(1, Math.round(width)),
  height: Math.max(1, Math.round(height)),
  pixelRatio: window.devicePixelRatio || 1,
})

/** Starts the worker and hands it a new canvas, or says in plain words why it cannot. */
function launch(url: string, label: string, viewport: Viewport): Launched {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%' })
  const out = listeners()
  let worker: Worker | undefined
  try {
    const offscreen = canvas.transferControlToOffscreen()
    worker = new Worker(url, { type: 'module', name: label })
    worker.postMessage({ type: 'pgmaps-worker-init', canvas: offscreen, viewport }, [offscreen])
  } catch {
    // A web view can expose WebGPU yet refuse an offscreen canvas or a worker.
    worker?.terminate()
    throw new Error(
      typeof canvas.transferControlToOffscreen === 'function'
        ? 'the browser could not start the graphics worker.'
        : 'this browser does not support background drawing.',
    )
  }
  worker.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as { type?: unknown; left?: unknown; top?: unknown; width?: unknown; height?: unknown }
    if (data?.type === 'pgmaps-engine-viewport') {
      const px = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? `${value}px` : null)
      const [left, top, width, height] = [px(data.left), px(data.top), px(data.width), px(data.height)]
      if (left && top && width && height) Object.assign(canvas.style, { left, top, width, height })
      return
    }
    out.emit(event.data)
  })
  worker.addEventListener('error', (event: ErrorEvent) => {
    const message = event.message || 'the graphics module could not load.'
    out.emit({ type: 'pgmaps-engine-error', message })
  })
  worker.addEventListener('messageerror', () =>
    out.emit({ type: 'pgmaps-engine-error', message: 'a message could not be read.' }),
  )
  return { worker, canvas, out }
}

/**
 * Starts an engine before there is anywhere to draw, so its code, its files and the compiling of its shaders (many
 * seconds the first time on a phone) go on while the page still reads its own files. The next `startEngineWorker`
 * for the same address takes it over, with all it has said; otherwise it is stopped, by the returned function or
 * after a minute. `scene` is what the page can already say of it (`pgmaps-warm`). One that cannot start says nothing:
 * the real start reports what is wrong.
 */
export function warmEngineWorker(url: string, label: string, scene: WarmScene): () => void {
  const address = absoluteUrl(url)
  const already = held.get(address)
  if (already) return already.release
  let started: Launched
  try {
    started = launch(address, label, viewportOf(window.innerWidth, window.innerHeight))
  } catch {
    return () => undefined
  }
  started.worker.postMessage({ type: 'pgmaps-warm', ...scene })
  const release = () => {
    if (held.get(address) !== entry) return
    takeHeld(address)
    entry.worker.terminate()
  }
  const entry: HeldEngine = { ...started, release, timer: setTimeout(release, HOLD_MS) }
  held.set(address, entry)
  return release
}

function takeHeld(address: string): Launched | null {
  const entry = held.get(address)
  if (!entry) return null
  held.delete(address)
  clearTimeout(entry.timer)
  return entry
}

/**
 * Starts an engine's worker drawing into a canvas laid over `box`: the canvas is handed over as an OffscreenCanvas
 * (`pgmaps-worker-init`), the box's size follows it (`pgmaps-worker-viewport`), and the canvas is placed where the
 * engine says its drawing sits (`pgmaps-engine-viewport`, a letterboxed lens). A script that fails to load or a
 * worker that throws reaches the listeners as `pgmaps-engine-error`, like an engine's own. An engine started early for
 * this address (`warmEngineWorker`) is the one used.
 */
export function startEngineWorker(
  url: string,
  box: HTMLElement,
  label: string,
): EngineConnection & { canvas: HTMLCanvasElement } {
  const viewport = () => viewportOf(box.clientWidth, box.clientHeight)
  const early = takeHeld(absoluteUrl(url))
  let engine: Launched
  try {
    engine = early ?? launch(url, label, viewport())
  } catch (error) {
    // Queue the failure for the session so the usual fallback can take over.
    const out = listeners()
    out.emit({ type: 'pgmaps-engine-error', fatal: true, message: (error as Error).message })
    const canvas = document.createElement('canvas')
    return { canvas, channel: { listen: out.listen, post: () => undefined }, dispose: out.clear }
  }
  const { worker, canvas, out } = engine
  box.appendChild(canvas)

  // The box's size, posted as it changes (not kept in React state: the worker is the only reader).
  let last = ''
  const follow = () => {
    const next = viewport()
    const key = `${next.width}x${next.height}@${next.pixelRatio}`
    if (key === last) return
    last = key
    worker.postMessage({ type: 'pgmaps-worker-viewport', viewport: next })
  }
  // Started early, it was told the window's size: it has the box's before the scene comes.
  if (early) follow()
  const observer = new ResizeObserver(follow)
  observer.observe(box)

  return {
    canvas,
    channel: {
      post: (data, transfer = []) => worker.postMessage(data, transfer),
      listen: out.listen,
    },
    dispose: () => {
      observer.disconnect()
      out.clear()
      worker.terminate()
      canvas.remove()
    },
  }
}
