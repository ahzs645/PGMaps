/**
 * What the growing live map loads: the atlas (`liveAtlas.ts`), the forest and light grid, the sheet
 * of stamps, and a few workers that make its tiles. Until it is here the map shows the drawing's own
 * land and the tiled hatch, so a slow or failed load leaves a map, not a gap.
 */
import { useEffect, useState } from 'react'
import type { GrowingMarksTile, StampSheet } from '@/components/ui/map-layers'
import { withBase } from '@/lib/dataUrl'
import { fetchJson } from '@/lib/fetchJson'
import { LIVE_ATLAS_URL, LIVE_COVER_URL, type LiveAtlasFile } from '@/lib/illustratedMap/liveAtlas'
import { STAMP_SHEET, type LiveCover } from '@/lib/illustratedMap/liveGrowth'
import { stampSheetSvg } from '@/lib/illustratedMap/liveStamps'
import type { LiveInkJob, LiveInkMessage, LiveInkReply } from './liveInk.worker'

/** A job as asked for: the pool numbers it. */
export type LiveInkRequest = LiveInkJob extends infer Job ? (Job extends LiveInkJob ? Omit<Job, 'id'> : never) : never

export interface LiveInk {
  atlas: LiveAtlasFile
  sheet: StampSheet
  make: (job: LiveInkRequest) => Promise<GrowingMarksTile | null>
}

const SHEET_CELL = 128

/** Workers for a machine: one core left for the page, no more than three (each holds the ground). */
const poolSize = () => Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 1))

async function picture(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

async function readCover({ grid }: LiveAtlasFile): Promise<LiveCover> {
  const image = await picture(withBase(LIVE_COVER_URL))
  const canvas = document.createElement('canvas')
  canvas.width = grid.width
  canvas.height = grid.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('The forest cover could not be read.')
  context.drawImage(image, 0, 0)
  const { data } = context.getImageData(0, 0, grid.width, grid.height)
  const light = new Uint8Array(grid.width * grid.height)
  const kind = new Uint8Array(grid.width * grid.height)
  for (let i = 0; i < light.length; i++) {
    light[i] = data[4 * i]
    kind[i] = Math.round(data[4 * i + 1] / 40)
  }
  return { ...grid, light, kind }
}

async function drawSheet(): Promise<StampSheet> {
  const image = await picture(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(stampSheetSvg(SHEET_CELL))}`)
  const canvas = document.createElement('canvas')
  canvas.width = STAMP_SHEET.columns * SHEET_CELL
  canvas.height = STAMP_SHEET.rows * SHEET_CELL
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
  return { image: canvas, columns: STAMP_SHEET.columns, rows: STAMP_SHEET.rows, anchor: STAMP_SHEET.anchor }
}

/** A worker that fails is started again this many times; after that its share goes to the others. */
const MAX_RESTARTS = 2

interface Slot {
  /** Null once it has failed too often. */
  worker: Worker | null
  busy: number
  restarts: number
}

export class InkPool {
  private readonly slots: Slot[] = []
  private readonly jobs = new Map<
    number,
    { resolve: (tile: GrowingMarksTile | null) => void; reject: (error: Error) => void; slot: Slot }
  >()
  private next = 1
  private closed = false
  constructor(
    private readonly start: () => Worker,
    size: number,
  ) {
    for (let i = 0; i < size; i++) {
      const slot: Slot = { worker: null, busy: 0, restarts: 0 }
      this.open(slot)
      this.slots.push(slot)
    }
  }
  private open(slot: Slot) {
    const worker = this.start()
    slot.worker = worker
    worker.onmessage = ({ data }: MessageEvent<LiveInkReply>) => {
      const job = this.jobs.get(data.id)
      if (!job) return
      this.jobs.delete(data.id)
      slot.busy--
      if (data.error) job.reject(new Error(data.error))
      else job.resolve(data.data && data.count ? { data: data.data, count: data.count } : null)
    }
    // The worker itself failed. What it held fails, and the layer asks for those tiles again; left as
    // it was, idle and deaf, it would be handed every job that follows.
    worker.onerror = (event) => {
      event.preventDefault()
      if (slot.worker !== worker) return
      worker.terminate()
      slot.worker = null
      slot.busy = 0
      if (slot.restarts++ < MAX_RESTARTS) this.open(slot)
      for (const [id, job] of this.jobs)
        if (job.slot === slot) {
          this.jobs.delete(id)
          job.reject(new Error(event.message || 'The map’s drawing worker stopped.'))
        }
    }
  }
  make = (request: LiveInkRequest): Promise<GrowingMarksTile | null> => {
    if (this.closed) return Promise.resolve(null)
    const slot = this.slots.filter((s) => s.worker).sort((a, b) => a.busy - b.busy)[0]
    if (!slot) return Promise.reject(new Error('The map’s drawing workers stopped.'))
    const id = this.next++
    slot.busy++
    return new Promise((resolve, reject) => {
      this.jobs.set(id, { resolve, reject, slot })
      slot.worker?.postMessage({ ...request, id } as LiveInkMessage)
    })
  }
  close() {
    this.closed = true
    for (const { worker } of this.slots) worker?.terminate()
    for (const { resolve } of this.jobs.values()) resolve(null)
    this.jobs.clear()
  }
}

/** The parts once all are here; `error` when they could not be loaded. */
export function useLiveInk(): { ink: LiveInk | null; error: string | null } {
  const [state, setState] = useState<{ ink: LiveInk | null; error: string | null }>({ ink: null, error: null })
  useEffect(() => {
    const controller = new AbortController()
    let pool: InkPool | null = null
    void (async () => {
      try {
        const [atlas, sheet] = await Promise.all([
          fetchJson<LiveAtlasFile>(LIVE_ATLAS_URL, controller.signal),
          drawSheet(),
        ])
        const cover = await readCover(atlas)
        if (controller.signal.aborted) return
        pool = new InkPool(() => {
          const worker = new Worker(new URL('./liveInk.worker.ts', import.meta.url), { type: 'module' })
          worker.postMessage({ type: 'start', cover } satisfies LiveInkMessage)
          return worker
        }, poolSize())
        setState({ ink: { atlas, sheet, make: pool.make }, error: null })
      } catch (error) {
        if (controller.signal.aborted) return
        setState({ ink: null, error: error instanceof Error ? error.message : String(error) })
      }
    })()
    return () => {
      controller.abort()
      pool?.close()
    }
  }, [])
  return state
}
