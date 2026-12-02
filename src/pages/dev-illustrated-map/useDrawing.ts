/**
 * The workshop's drawings, built in `drawing.worker.ts`. One worker for the page, kept between
 * builds so its hatch cache stays warm. `useDrawing` shows the last finished drawing while the next
 * is built and asks only for the newest settings: a slider dragged through twenty values while a
 * two-second build runs costs one more build, not twenty. Browser-only.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { buildDrawing, type DrawingRequest } from '@/lib/illustratedMap/drawing'
import { loadGeographyPaths } from '@/lib/illustratedMap/geographyPathsLoad'
import { buildPreviewSvg } from '@/lib/illustratedMap/preview'
import type { DrawingAsk, DrawingReply } from './drawing.worker'

export interface Drawn {
  /** The SVG as written, for a download or *Open in a new tab*. */
  file: Blob
  /** What the browser shows: the same drawing with its hatch strokes batched. */
  preview: Blob
}

const SVG_TYPE = 'image/svg+xml;charset=utf-8'

let worker: Worker | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (drawn: Drawn) => void; reject: (error: Error) => void }>()
/** The last request asked and its answer, shared by the preview and a download of the same settings. */
let last: { request: DrawingRequest; drawn: Promise<Drawn> } | null = null

function connect(): Worker | null {
  if (worker) return worker
  if (typeof Worker === 'undefined') return null
  const started = new Worker(new URL('./drawing.worker.ts', import.meta.url), { type: 'module' })
  started.onmessage = ({ data }: MessageEvent<DrawingReply>) => {
    const ask = waiting.get(data.id)
    if (!ask) return
    waiting.delete(data.id)
    if ('error' in data) ask.reject(Error(data.error))
    else ask.resolve({ file: data.file, preview: data.preview })
  }
  started.onerror = (event) => {
    // A worker that cannot start fails every waiting ask; the next ask starts a new one.
    const error = Error(event.message || 'The drawing could not be built.')
    for (const ask of waiting.values()) ask.reject(error)
    waiting.clear()
    started.terminate()
    if (worker === started) worker = null
    last = null
  }
  worker = started
  return started
}

/** Built in the page, where there is no worker or the lettering cannot be posted to one. */
async function drawHere(request: DrawingRequest | (() => string)): Promise<Drawn> {
  // A geographic drawing reads the large paths; a schematic one does not, and loading costs nothing twice.
  await loadGeographyPaths()
  return new Promise((resolve, reject) => {
    try {
      const svg = typeof request === 'function' ? request() : buildDrawing(request)
      const preview = buildPreviewSvg(svg)
      const file = new Blob([svg], { type: SVG_TYPE })
      resolve({ file, preview: preview === svg ? file : new Blob([preview], { type: SVG_TYPE }) })
    } catch (error) {
      reject(error instanceof Error ? error : Error(String(error)))
    }
  })
}

/**
 * A drawing of `request`. The same request object as the last ask shares its answer. `fallback`
 * builds it in the page when `request` is `null` (lettering a worker cannot read).
 */
export function draw(request: DrawingRequest | null, fallback: () => string): Promise<Drawn> {
  if (!request) return drawHere(fallback)
  if (last?.request === request) return last.drawn
  const target = connect()
  const drawn = target
    ? new Promise<Drawn>((resolve, reject) => {
        const id = nextId++
        waiting.set(id, { resolve, reject })
        target.postMessage({ id, request } satisfies DrawingAsk)
      })
    : drawHere(request)
  last = { request, drawn }
  // A failed ask is not kept: the same settings are tried again next time.
  drawn.catch(() => {
    if (last?.drawn === drawn) last = null
  })
  return drawn
}

export interface DrawingState {
  /** The last finished drawing, kept while the next is built; `null` before the first. */
  drawn: Drawn | null
  /** An object URL of `drawn.preview`, for an `<img>`. */
  previewUrl: string | null
  /** A newer drawing is being built. */
  pending: boolean
  error: string | null
}

/**
 * What to draw: the worker's request, and the same drawing built in the page for when `request`
 * is `null` (`geographicRequest` gives `null` for lettering a worker cannot read).
 */
export interface DrawingJob {
  request: DrawingRequest | null
  build: () => string
}

/**
 * The drawing of `job`, rebuilt when it changes (a new object). `null` asks for nothing and keeps
 * the last drawing, so a tab that does not show it costs nothing and shows it again at once.
 */
export function useDrawing(job: DrawingJob | null): DrawingState {
  const [state, setState] = useState<DrawingState>({ drawn: null, previewUrl: null, pending: false, error: null })
  // The newest job not yet asked for, and whether a build is running: one at a time, the newest next.
  const wanted = useRef<DrawingJob | null>(null)
  const running = useRef(false)
  const mounted = useRef(false)
  const shownUrl = useRef<string | null>(null)

  const pump = useCallback(function pump() {
    const next = wanted.current
    if (!next || running.current || !mounted.current) return
    wanted.current = null
    running.current = true
    setState((previous) => (previous.pending ? previous : { ...previous, pending: true }))
    draw(next.request, next.build).then(
      (drawn) => {
        running.current = false
        if (!mounted.current) return
        if (shownUrl.current) URL.revokeObjectURL(shownUrl.current)
        const previewUrl = (shownUrl.current = URL.createObjectURL(drawn.preview))
        setState({ drawn, previewUrl, pending: wanted.current !== null, error: null })
        pump()
      },
      (error: Error) => {
        running.current = false
        if (!mounted.current) return
        setState((previous) => ({ ...previous, pending: wanted.current !== null, error: error.message }))
        pump()
      },
    )
  }, [])

  useEffect(() => {
    mounted.current = true
    pump()
    return () => {
      mounted.current = false
    }
  }, [pump])
  useEffect(
    () => () => {
      if (shownUrl.current) URL.revokeObjectURL(shownUrl.current)
      shownUrl.current = null
    },
    [],
  )

  useEffect(() => {
    if (!job) return
    wanted.current = job
    pump()
  }, [job, pump])

  return state
}
