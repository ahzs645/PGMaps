import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRasterFormatChoice } from '@/components/ui/raster-format-field'
import { formatFor } from '@/lib/geotiff/tiffFormats'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import { colourCells } from '@/lib/rasterSources/style'
import { crsProjection } from '@/lib/rasterSources/window'
import type { NativeBox } from '@/lib/lidar/largeLaz'
import { CHM_NEIGHBOUR_BUFFER_M, groundInBox, type GroundPoints } from '@/lib/lidar/tileChm'
import type { TileChmJob, TileChmReply } from '@/lib/lidar/tileChm.worker'
import {
  CHM_METHOD,
  chmVrt,
  decodeGround,
  edgesName,
  encodeGround,
  grow,
  lentBoxes,
  neighboursOf,
  outputNames,
  readFolderTile,
  recordIsCurrent,
  surveyOf,
  vrtName,
  type FolderTile,
  type TileRecord,
} from '@/lib/lidar/tileChmFolder'
import type { ChmFolder } from './chmFolderAccess'

export type Corners = [[number, number], [number, number], [number, number], [number, number]]
export interface TilePicture {
  image: ImageData
  coordinates: Corners
}

export type TileState =
  | { status: 'waiting' }
  | { status: 'working'; phase: string; share: number }
  | { status: 'done'; record: TileRecord; picture: TilePicture | null; resumed: boolean }
  | { status: 'failed'; message: string }

export interface Unreadable {
  name: string
  message: string
}

const message = (e: unknown) => (e instanceof Error && e.message ? e.message : String(e))
const PHASES: Record<string, string> = {
  edges: 'Reading ground for its neighbours',
  ground: 'Reading ground',
  triangulate: 'Modelling the ground',
  heights: 'Heights above ground',
  writing: 'Writing the GeoTIFF',
}
export const phaseLabel = (phase: string) => PHASES[phase] ?? phase

/** Workers at once: each holds one tile's ground model, about half a gigabyte for a 28-million-return tile. */
export const MAX_WORKERS = 4
export const defaultWorkers = () =>
  typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 2) >= 8 ? 2 : 1

/** The four lon/lat corners of a grid in its CRS: north-west, north-east, south-east, south-west. */
export function gridCorners(epsg: number, west: number, north: number, east: number, south: number): Corners {
  const p = crsProjection(epsg)
  return [
    [west, north],
    [east, north],
    [east, south],
    [west, south],
  ].map((xy) => p.inverse(xy) as [number, number]) as Corners
}

const canopyStyle = () => rasterSource('meta-chm-v2')?.style ?? null

function pictureOf(
  preview: { width: number; height: number; values: Float32Array },
  record: TileRecord,
): TilePicture | null {
  const style = canopyStyle()
  if (!style || !record.epsg) return null
  const { west, north, width, height, cellM } = record.grid
  const rgba = colourCells(preview.values, style, undefined, { size: 128 })
  return {
    image: new ImageData(rgba, preview.width, preview.height),
    coordinates: gridCorners(record.epsg, west, north, west + width * cellM, north - height * cellM),
  }
}

async function pngOf(image: ImageData): Promise<Blob | null> {
  if (typeof OffscreenCanvas === 'undefined') return null
  const canvas = new OffscreenCanvas(image.width, image.height)
  canvas.getContext('2d')?.putImageData(image, 0, 0)
  return canvas.convertToBlob({ type: 'image/png' })
}

async function imageOf(blob: Blob): Promise<ImageData | null> {
  if (typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') return null
  const bitmap = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d')
  if (!context) return null
  context.drawImage(bitmap, 0, 0)
  return context.getImageData(0, 0, bitmap.width, bitmap.height)
}

/** One worker, one job at a time. */
class ChmWorker {
  private worker = new Worker(new URL('@/lib/lidar/tileChm.worker.ts', import.meta.url), { type: 'module' })
  private next = 1
  run<T extends TileChmReply>(
    job: TileChmJob extends infer J ? (J extends { id: number } ? Omit<J, 'id'> : never) : never,
    onProgress: (phase: string, share: number) => void,
    transfer: Transferable[] = [],
  ): Promise<T> {
    const id = this.next++
    return new Promise((resolve, reject) => {
      this.worker.onmessage = ({ data }: MessageEvent<TileChmReply>) => {
        if (data.id !== id) return
        if (data.type === 'progress') onProgress(data.phase, data.total ? data.done / data.total : 0)
        else if (data.type === 'error') reject(Error(data.message))
        else resolve(data as T)
      }
      this.worker.onerror = (event) => reject(Error(event.message || 'The worker stopped.'))
      this.worker.postMessage({ ...job, id }, transfer)
    })
  }
  stop() {
    this.worker.terminate()
  }
}

/** Runs `jobs` on up to `count` workers, each job given the worker it runs on. */
async function onWorkers<T>(
  items: readonly T[],
  workers: ChmWorker[],
  job: (item: T, worker: ChmWorker) => Promise<void>,
  stopped: () => boolean,
) {
  let at = 0
  await Promise.all(
    workers.map(async (worker) => {
      while (at < items.length && !stopped()) await job(items[at++], worker)
    }),
  )
}

export function useTileChmRun() {
  const [folder, setFolder] = useState<ChmFolder | null>(null)
  const [tiles, setTiles] = useState<FolderTile[]>([])
  const [unreadable, setUnreadable] = useState<Unreadable[]>([])
  const [states, setStates] = useState<Record<string, TileState>>({})
  const [scanning, setScanning] = useState(false)
  const [running, setRunning] = useState(false)
  const [workerCount, setWorkerCount] = useState(defaultWorkers)
  const [matchEdges, setMatchEdges] = useState(true)
  const [formatId, setFormatId] = useRasterFormatChoice('lidar-chm', 'height')
  const [runError, setRunError] = useState<string | null>(null)
  const [started, setStarted] = useState<number | null>(null)
  const workers = useRef<ChmWorker[]>([])
  const stopRef = useRef(false)
  const generation = useRef(0)

  const setState = useCallback((name: string, state: TileState) => setStates((s) => ({ ...s, [name]: state })), [])

  const neighbourNames = useCallback(
    (list: FolderTile[], i: number) => (matchEdges ? neighboursOf(list, i).map((j) => list[j].name) : []),
    [matchEdges],
  )

  const stopWorkers = () => {
    for (const w of workers.current) w.stop()
    workers.current = []
  }
  useEffect(() => () => stopWorkers(), [])

  /** Reads every file's header and the records a previous run left. */
  const open = useCallback(
    async (next: ChmFolder) => {
      const gen = ++generation.current
      stopRef.current = true
      stopWorkers()
      setRunning(false)
      setFolder(next)
      setTiles([])
      setStates({})
      setUnreadable([])
      setRunError(null)
      setScanning(true)
      const list: FolderTile[] = []
      const bad: Unreadable[] = []
      for (const file of next.files) {
        try {
          list.push(await readFolderTile(file))
        } catch (e) {
          bad.push({ name: file.name, message: message(e) })
        }
        if (gen !== generation.current) return
      }
      for (const t of list) if (!t.epsg) bad.push({ name: t.name, message: 'The file names no CRS (EPSG code).' })
      const placed = list.filter((t) => t.epsg)
      const found: Record<string, TileState> = {}
      for (let i = 0; i < placed.length; i++) {
        const t = placed[i]
        const names = outputNames(t)
        found[t.name] = { status: 'waiting' }
        const recordBlob = await next.read(names.record)
        if (!recordBlob) continue
        try {
          const record = JSON.parse(await recordBlob.text()) as TileRecord
          if (!recordIsCurrent(record, t, matchEdges ? neighboursOf(placed, i).map((j) => placed[j].name) : []))
            continue
          if (!(await next.read(names.tif))) continue
          const png = await next.read(names.preview)
          const image = png ? await imageOf(png).catch(() => null) : null
          const { west, north, width, height, cellM } = record.grid
          found[t.name] = {
            status: 'done',
            record,
            resumed: true,
            picture:
              image && record.epsg
                ? {
                    image,
                    coordinates: gridCorners(record.epsg, west, north, west + width * cellM, north - height * cellM),
                  }
                : null,
          }
        } catch {
          // A damaged record is made again.
        }
        if (gen !== generation.current) return
      }
      setTiles(placed)
      setUnreadable(bad)
      setStates(found)
      setScanning(false)
    },
    [matchEdges],
  )

  const writeVrts = useCallback(async (list: FolderTile[], current: Record<string, TileState>, target: ChmFolder) => {
    const surveys = new Map<string, { epsg: number; files: { file: string; grid: TileRecord['grid'] }[] }>()
    for (const t of list) {
      const s = current[t.name]
      if (s?.status !== 'done' || !t.epsg) continue
      const key = surveyOf(t)
      const entry = surveys.get(key) ?? { epsg: t.epsg, files: [] }
      entry.files.push({ file: outputNames(t).tif, grid: s.record.grid })
      surveys.set(key, entry)
    }
    for (const [key, { epsg, files }] of surveys) await target.write(vrtName(key), chmVrt(epsg, files))
  }, [])

  const mosaics = useRef<Promise<void>>(Promise.resolve())
  /** Rewrites each survey's VRT; one write at a time, since workers finish together. */
  const writeMosaics = useCallback(
    (list: FolderTile[], current: Record<string, TileState>, target: ChmFolder) =>
      (mosaics.current = mosaics.current.catch(() => undefined).then(() => writeVrts(list, current, target))),
    [writeVrts],
  )
  const start = useCallback(async () => {
    if (!folder || running) return
    const gen = generation.current
    stopRef.current = false
    setRunError(null)
    setRunning(true)
    setStarted(Date.now())
    const list = tiles
    const live = { ...states }
    const update = (name: string, state: TileState) => {
      live[name] = state
      setState(name, state)
    }
    const stopped = () => stopRef.current || gen !== generation.current
    stopWorkers()
    workers.current = Array.from({ length: Math.max(1, Math.min(MAX_WORKERS, workerCount)) }, () => new ChmWorker())
    try {
      const todo = list.map((_, i) => i).filter((i) => live[list[i].name]?.status !== 'done')
      // Ground each tile lends its neighbours, read once and kept beside the models.
      const lent = new Map<number, { name: string; boxes: NativeBox[] }>()
      if (matchEdges)
        for (const i of todo)
          for (const j of neighboursOf(list, i))
            if (!lent.has(j)) {
              const boxes = lentBoxes(list, j)
              lent.set(j, { name: edgesName(list[j], boxes), boxes })
            }
      const toRead: number[] = []
      for (const [j, { name }] of lent) if (!(await folder.read(name))) toRead.push(j)
      await onWorkers(
        toRead,
        workers.current,
        async (j, worker) => {
          const t = list[j]
          const before = live[t.name]
          update(t.name, { status: 'working', phase: 'edges', share: 0 })
          try {
            const reply = await worker.run<Extract<TileChmReply, { type: 'ground' }>>(
              { type: 'ground', file: folder.files.find((f) => f.name === t.name)!, boxes: lent.get(j)!.boxes },
              (phase, share) => update(t.name, { status: 'working', phase, share }),
            )
            await folder.write(lent.get(j)!.name, encodeGround(reply.ground))
            update(t.name, before?.status === 'done' ? before : { status: 'waiting' })
          } catch (e) {
            if (stopped()) return
            update(t.name, {
              status: 'failed',
              message: `Its ground for the neighbours could not be read: ${message(e)}`,
            })
          }
        },
        stopped,
      )
      await onWorkers(
        todo,
        workers.current,
        async (i, worker) => {
          const t = list[i]
          if (live[t.name]?.status === 'failed') return
          update(t.name, { status: 'working', phase: 'ground', share: 0 })
          const t0 = performance.now()
          try {
            const neighbours = matchEdges ? neighboursOf(list, i) : []
            const reach = grow(t.box, CHM_NEIGHBOUR_BUFFER_M)
            const extraGround: GroundPoints[] = []
            for (const j of neighbours) {
              const blob = await folder.read(lent.get(j)!.name)
              if (!blob) throw Error(`The ground lent by ${list[j].name} is missing.`)
              extraGround.push(groundInBox(decodeGround(new Uint8Array(await blob.arrayBuffer())), reach))
            }
            const reply = await worker.run<Extract<TileChmReply, { type: 'chm' }>>(
              {
                type: 'chm',
                file: folder.files.find((f) => f.name === t.name)!,
                extraGround,
                format: formatFor('height', formatId),
              },
              (phase, share) => update(t.name, { status: 'working', phase, share }),
              extraGround.flatMap((g) => [g.xy.buffer, g.z.buffer]),
            )
            const names = outputNames(t)
            const record: TileRecord = {
              method: CHM_METHOD,
              source: { name: t.name, size: t.size, lastModified: t.lastModified },
              epsg: reply.epsg,
              grid: reply.grid,
              neighbours: neighbours.map((j) => list[j].name),
              stats: reply.stats,
              filledCells: reply.summary.filledCells,
              maxHeightM: reply.summary.maxHeightM,
              format: formatId,
              seconds: (performance.now() - t0) / 1000,
              made: new Date().toISOString(),
            }
            await folder.write(names.tif, reply.tif)
            const picture = pictureOf(reply.preview, record)
            const png = picture ? await pngOf(picture.image).catch(() => null) : null
            if (png) await folder.write(names.preview, png)
            // The record last: it is what says the tile is finished.
            await folder.write(names.record, JSON.stringify(record, null, 1))
            update(t.name, { status: 'done', record, picture, resumed: false })
            await writeMosaics(list, live, folder)
          } catch (e) {
            if (stopped()) {
              update(t.name, { status: 'waiting' })
              return
            }
            update(t.name, { status: 'failed', message: message(e) })
          }
        },
        stopped,
      )
    } catch (e) {
      if (!stopped()) setRunError(message(e))
    } finally {
      stopWorkers()
      if (gen === generation.current) {
        for (const t of list) if (live[t.name]?.status === 'working') update(t.name, { status: 'waiting' })
        setRunning(false)
      }
    }
  }, [folder, running, tiles, states, matchEdges, workerCount, formatId, setState, writeMosaics])

  const stop = useCallback(() => {
    stopRef.current = true
    stopWorkers()
    setRunning(false)
    setStates((s) =>
      Object.fromEntries(
        Object.entries(s).map(([k, v]): [string, TileState] => [k, v.status === 'working' ? { status: 'waiting' } : v]),
      ),
    )
  }, [])

  const counts = useMemo(() => {
    const c = { done: 0, failed: 0, working: 0, waiting: 0 }
    for (const t of tiles) c[states[t.name]?.status ?? 'waiting']++
    return c
  }, [tiles, states])

  return {
    folder,
    tiles,
    unreadable,
    states,
    scanning,
    running,
    started,
    counts,
    runError,
    workerCount,
    setWorkerCount,
    matchEdges,
    setMatchEdges,
    formatId,
    setFormatId,
    neighbourNames,
    open,
    start,
    stop,
  }
}
