/**
 * _Canopy from your tiles_ as atoms (`docs/state-atoms.md`; guide `docs/lidar-tile-chm.md`): the
 * folder scan and the run are function atoms, so a newer folder, Stop or leaving the page interrupts
 * them (their signal aborts and their workers are terminated) where a generation counter and a stop
 * flag were checked before. What they find is kept in `keepAlive` atoms the page reads.
 *
 * Web bindings: workers, `ImageData` and `OffscreenCanvas`. Outputs go into the chosen folder (or the
 * visit's memory, `ChmFolder`), never browser storage, and each tile's record is written last.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import type { WorkerHandle, WorkerStarter } from '@/lib/state/worker'
import { formatFor, type RasterFormatId } from '@/lib/geotiff/tiffFormats'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import { colourCells } from '@/lib/rasterSources/style'
import { crsProjection } from '@/lib/rasterSources/window'
import type { NativeBox } from '@/lib/lidar/largeLaz'
import { CHM_NEIGHBOUR_BUFFER_M, groundInBox, type GroundPoints, type TileChmStats } from '@/lib/lidar/tileChm'
import { groundCacheBudgets } from '@/lib/lidar/tileChmTime'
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
import type { ChmFolder } from '../../tileChm/chmFolderAccess'

export type Corners = [[number, number], [number, number], [number, number], [number, number]]
export interface TilePicture {
  image: ImageData
  coordinates: Corners
}

type CompletedTile = { status: 'done'; record: TileRecord; picture: TilePicture | null; resumed: boolean }

export type TileState =
  | { status: 'waiting'; reusingGround?: boolean }
  | { status: 'working'; phase: string; share: number; since: number; reusingGround?: boolean; lender?: CompletedTile }
  | CompletedTile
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
export class ChmWorker {
  constructor(private worker: WorkerHandle) {}
  private next = 1
  run<T extends TileChmReply>(
    job: TileChmJob extends infer J ? (J extends { id: number } ? Omit<J, 'id'> : never) : never,
    onProgress: (phase: string, share: number) => void,
    transfer: Transferable[] = [],
  ): Promise<T> {
    const id = this.next++
    return new Promise((resolve, reject) => {
      this.worker.onmessage = (event) => {
        const data = event.data as TileChmReply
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

/** How the run starts a worker; a test gives a fake through the registry. */
export const tileChmWorkerAtom = Atom.make<WorkerStarter>({
  start: () => new Worker(new URL('@/lib/lidar/tileChm.worker.ts', import.meta.url), { type: 'module' }),
}).pipe(Atom.keepAlive, Atom.withLabel('lidar:tile-chm-worker'))

export interface TileChmScan {
  folder: ChmFolder | null
  tiles: FolderTile[]
  unreadable: Unreadable[]
}
const NO_SCAN: TileChmScan = { folder: null, tiles: [], unreadable: [] }

/** The folder open and the tiles read from it. */
export const tileChmScanAtom = Atom.make<TileChmScan>(NO_SCAN).pipe(
  Atom.keepAlive,
  Atom.withLabel('lidar:tile-chm-scan'),
)
/** Each tile's state, by file name. */
export const tileChmStatesAtom = Atom.make<Record<string, TileState>>({}).pipe(
  Atom.keepAlive,
  Atom.withLabel('lidar:tile-chm-states'),
)

const aborted = (signal: AbortSignal) => signal.aborted

/** Reads every file's header and the records a previous run left. */
async function scanFolder(next: ChmFolder, matchEdges: boolean, signal: AbortSignal) {
  const list: FolderTile[] = []
  const bad: Unreadable[] = []
  for (const file of next.files) {
    try {
      list.push(await readFolderTile(file))
    } catch (e) {
      bad.push({ name: file.name, message: message(e) })
    }
    if (aborted(signal)) return null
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
      if (!recordIsCurrent(record, t, matchEdges ? neighboursOf(placed, i).map((j) => placed[j].name) : [])) continue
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
    if (aborted(signal)) return null
  }
  return { tiles: placed, unreadable: bad, states: found }
}

/**
 * Writing a folder opens it: the scan before is interrupted, the tiles and states are cleared and
 * then filled from what the folder holds. The page stops a run before opening another folder.
 */
export const tileChmOpenAtom = Atom.fn((ask: { folder: ChmFolder; matchEdges: boolean }, get) =>
  Effect.gen(function* () {
    get.set(tileChmScanAtom, { ...NO_SCAN, folder: ask.folder })
    get.set(tileChmStatesAtom, {})
    const found = yield* Effect.tryPromise({
      try: (signal) => scanFolder(ask.folder, ask.matchEdges, signal),
      catch: (e) => message(e),
    })
    if (!found) return
    get.set(tileChmScanAtom, { folder: ask.folder, tiles: found.tiles, unreadable: found.unreadable })
    get.set(tileChmStatesAtom, found.states)
  }),
).pipe(Atom.withLabel('lidar:tile-chm-open'))

export interface TileChmRunAsk {
  folder: ChmFolder
  tiles: FolderTile[]
  states: Record<string, TileState>
  matchEdges: boolean
  workerCount: number
  rustHeights?: boolean
  formatId: RasterFormatId
}

/** The folder VRT and optional downloads must use the same sources in the same order. */
export function finishedSurveys(list: readonly FolderTile[], states: Record<string, TileState>) {
  const surveys = new Map<string, { epsg: number; files: { file: string; grid: TileRecord['grid'] }[] }>()
  for (const t of list) {
    const s = states[t.name]
    if (s?.status !== 'done' || !t.epsg) continue
    const key = surveyOf(t)
    const entry = surveys.get(key) ?? { epsg: t.epsg, files: [] }
    entry.files.push({ file: outputNames(t).tif, grid: s.record.grid })
    surveys.set(key, entry)
  }
  return surveys
}

/**
 * The run itself: `stopped` is true once the run is interrupted, and nothing is written after. `now`
 * is the registry's clock (ms), which stamps each tile's record.
 */
async function runTiles(
  { folder, tiles: list, states, matchEdges, formatId, rustHeights }: TileChmRunAsk,
  workers: ChmWorker[],
  signal: AbortSignal,
  publish: (states: Record<string, TileState>) => void,
  now: () => number,
) {
  const live = { ...states }
  const stopped = () => aborted(signal)
  // Workers report separately. Paint the latest fractions together to avoid queuing
  // many redraws on a busy device. Stage transitions and finished records are immediate.
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    clearTimeout(timer)
    timer = undefined
    if (!stopped()) publish({ ...live })
  }
  const update = (name: string, state: TileState) => {
    if (stopped()) return
    const prev = live[name]
    live[name] = state
    if (prev?.status === 'working' && state.status === 'working' && state.phase === prev.phase)
      timer ??= setTimeout(flush, 750)
    else flush()
  }
  let mosaics: Promise<void> = Promise.resolve()
  /** Rewrites each survey's VRT; one write at a time, since workers finish together. */
  const writeMosaics = () =>
    (mosaics = mosaics
      .catch(() => undefined)
      .then(async () => {
        for (const [key, { epsg, files }] of finishedSurveys(list, live))
          await folder.write(vrtName(key), chmVrt(epsg, files))
      }))
  try {
    const todo = list.map((_, i) => i).filter((i) => live[list[i].name]?.status !== 'done')
    for (const i of todo) if (live[list[i].name]?.status === 'failed') update(list[i].name, { status: 'waiting' })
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
    const budgets = groundCacheBudgets(list, todo, new Set(toRead), workers.length)
    // Run-local and transferable. Never save whole-tile ground to the folder or to page state.
    const scans = new Map<
      number,
      { edgeMs: number; ownGround?: Int32Array[]; decompression?: TileChmStats['decompression'] }
    >()
    await onWorkers(
      toRead,
      workers,
      async (j, worker) => {
        const t = list[j]
        const before = live[t.name]
        // A missing edge file can require a fresh scan of an already finished neighbour.
        // Keep its model available if this loan fails or the user stops during the scan.
        const lender = before?.status === 'done' ? before : undefined
        const since = now()
        const progress = (phase: string, share: number) =>
          update(t.name, { status: 'working', since, phase, share, lender })
        progress('edges', 0)
        try {
          const start = performance.now()
          const reply = await worker.run<Extract<TileChmReply, { type: 'ground' }>>(
            {
              type: 'ground',
              file: folder.files.find((f) => f.name === t.name)!,
              boxes: lent.get(j)!.boxes,
              cacheBytes: budgets.get(j),
            },
            progress,
          )
          if (stopped()) return
          await folder.write(lent.get(j)!.name, encodeGround(reply.ground))
          scans.set(j, {
            edgeMs: performance.now() - start,
            ownGround: reply.ownGround,
            decompression: reply.decompression,
          })
          update(t.name, lender ?? { status: 'waiting', reusingGround: !!reply.ownGround })
        } catch (e) {
          if (stopped()) return
          if (lender) return update(t.name, lender)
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
      workers,
      async (i, worker) => {
        const t = list[i]
        if (live[t.name]?.status === 'failed') return
        const scan = scans.get(i)
        scans.delete(i)
        const ownGround = scan?.ownGround
        const reusingGround = !!ownGround
        const since = now()
        update(t.name, { status: 'working', since, phase: 'ground', share: 0, reusingGround })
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
          const cachedPoints = ownGround?.reduce((n, c) => n + c.length / 3, 0) ?? 0
          const cachedBytes = ownGround?.reduce((n, c) => n + c.buffer.byteLength, 0) ?? 0
          const reply = await worker.run<Extract<TileChmReply, { type: 'chm' }>>(
            {
              type: 'chm',
              rustHeights,
              file: folder.files.find((f) => f.name === t.name)!,
              ownGround,
              extraGround,
              format: formatFor('height', formatId),
            },
            (phase, share) => update(t.name, { status: 'working', since, phase, share, reusingGround }),
            [...extraGround.flatMap((g) => [g.xy.buffer, g.z.buffer]), ...(ownGround ?? []).map((c) => c.buffer)],
          )
          if (stopped()) return
          const names = outputNames(t)
          if (reply.stats.decompression && scan?.decompression) {
            reply.stats.decompression.batchCalls += scan.decompression.batchCalls
            reply.stats.decompression.batchPoints += scan.decompression.batchPoints
            reply.stats.decompression.pointCalls += scan.decompression.pointCalls
          }
          const record: TileRecord = {
            method: CHM_METHOD,
            source: { name: t.name, size: t.size, lastModified: t.lastModified },
            epsg: reply.epsg,
            grid: reply.grid,
            neighbours: neighbours.map((j) => list[j].name),
            stats: {
              ...reply.stats,
              reads: {
                passes: scan && !reusingGround ? 3 : 2,
                cache: reusingGround
                  ? 'reused'
                  : scan
                    ? budgets.has(i)
                      ? 'overflow'
                      : 'unbudgeted'
                    : lent.has(i)
                      ? 'saved-edges'
                      : 'none',
                cachedPoints,
                cachedBytes,
                edgeMs: scan?.edgeMs ?? 0,
              },
            },
            filledCells: reply.summary.filledCells,
            maxHeightM: reply.summary.maxHeightM,
            format: formatId,
            seconds: (performance.now() - t0) / 1000,
            made: new Date(now()).toISOString(),
          }
          await folder.write(names.tif, reply.tif)
          const picture = pictureOf(reply.preview, record)
          const png = picture ? await pngOf(picture.image).catch(() => null) : null
          if (png) await folder.write(names.preview, png)
          // The record last: it is what says the tile is finished.
          await folder.write(names.record, JSON.stringify(record, null, 1))
          update(t.name, { status: 'done', record, picture, resumed: false })
          await writeMosaics()
        } catch (e) {
          if (!stopped()) update(t.name, { status: 'failed', message: message(e) })
        }
      },
      stopped,
    )
  } finally {
    clearTimeout(timer)
    for (const t of list) {
      const state = live[t.name]
      if (state?.status === 'working') update(t.name, state.lender ?? { status: 'waiting' })
    }
  }
}

/**
 * Writing an ask starts the run on its own workers, which are terminated when it ends, fails, is
 * stopped (`Atom.Reset`) or the page goes. Its failure is the run's error; each tile's own failure
 * is in its state.
 */
// Through the tool's runtime, so a record's `made` is the registry's clock (a test's fixed instant).
export const tileChmRunAtom = toolRuntime
  .fn((ask: TileChmRunAsk, get) =>
    Effect.clockWith((clock) =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          const { start } = get(tileChmWorkerAtom)
          return Array.from(
            { length: Math.max(1, Math.min(MAX_WORKERS, ask.workerCount)) },
            () => new ChmWorker(start()),
          )
        }),
        (workers) =>
          Effect.tryPromise({
            try: (signal) =>
              runTiles(
                ask,
                workers,
                signal,
                (states) => get.registry.set(tileChmStatesAtom, states),
                () => clock.currentTimeMillisUnsafe(),
              ),
            catch: (e) => message(e),
          }),
        (workers) => Effect.sync(() => workers.forEach((w) => w.stop())),
      ),
    ),
  )
  .pipe(Atom.withLabel('lidar:tile-chm-run'))

/** What the page shows once a run is stopped: no tile still working. */
export const settleStopped = (states: Record<string, TileState>) =>
  Object.fromEntries(
    Object.entries(states).map(([k, v]): [string, TileState] => [
      k,
      v.status === 'working'
        ? (v.lender ?? { status: 'waiting' })
        : v.status === 'waiting' && v.reusingGround
          ? { status: 'waiting' }
          : v,
    ]),
  )
