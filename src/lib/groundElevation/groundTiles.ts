/**
 * The page's side of the ground worker: one worker and one MapLibre protocol for every map,
 * `pgmaps-ground://{kind}/{z}/{x}/{y}`, the choices behind them, and the LiDAR files added.
 *
 * A change of choice, or LiDAR arriving, keeps each tile's address. Maps listen (`onRedraw`) and ask
 * for the tiles afresh, so the old ones stay drawn until the new ones are ready.
 */
import * as maplibregl from 'maplibre-gl'
import { dropFile, keepFile, keptFiles } from './groundFileStore'
import {
  TILE_KINDS,
  type ExportAnswer,
  type ExportRequest,
  type FromWorker,
  type GroundSettings,
  type TileKind,
  type ToWorker,
  type View,
} from './groundMessages'
import { SPACINGS } from './groundTile'

const PROTOCOL = 'pgmaps-ground'
export const groundTileUrl = (kind: TileKind) => `${PROTOCOL}://${kind}/{z}/{x}/{y}`
const SETTINGS_KEY = 'pgmaps-ground-source'

export type Tiles = [z: number, x: number, y: number][]
export interface AddedFile {
  key: string
  name: string
  /** Metres between its heights, once it has been read. */
  cellM?: number
  bounds?: [number, number, number, number]
  error?: string
}
export interface GroundState extends GroundSettings {
  files: AddedFile[]
}

export function parseSettings(text: string | null): GroundSettings {
  try {
    const kept = JSON.parse(text ?? '{}') as Partial<GroundSettings> | null
    return {
      source: kept?.source === 'general' ? 'general' : 'best',
      spacing: SPACINGS.find((m) => m === kept?.spacing) ?? 0,
    }
  } catch {
    return { source: 'best', spacing: 0 }
  }
}
const stored = () => {
  try {
    return parseSettings(localStorage.getItem(SETTINGS_KEY))
  } catch {
    return parseSettings(null)
  }
}

let state: GroundState = { ...stored(), files: [] }
const watchers = new Set<() => void>()
const redraws = new Set<(tiles?: Tiles) => void>()
function change(next: Partial<GroundState>) {
  state = { ...state, ...next }
  for (const watcher of watchers) watcher()
}
/** Every tile, or only those named. */
const redraw = (tiles?: Tiles) => {
  for (const listener of redraws) listener(tiles)
}
export function onRedraw(listener: (tiles?: Tiles) => void) {
  redraws.add(listener)
  return () => {
    redraws.delete(listener)
  }
}

let worker: Worker | undefined
let asked = 0
const answers = new Map<number, (message: Extract<FromWorker, { id: number }>) => void>()
const fileAnswers = new Map<string, (message: Extract<FromWorker, { type: 'file' }>) => void>()

function tell(message: ToWorker) {
  if (!worker) {
    worker = new Worker(new URL('./ground.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'sharper') redraw(data.tiles)
      else if (data.type === 'file') {
        fileAnswers.get(data.key)?.(data)
        fileAnswers.delete(data.key)
      } else {
        answers.get(data.id)?.(data)
        if (data.type !== 'progress') answers.delete(data.id)
      }
    }
    const { source, spacing } = state
    worker.postMessage({ type: 'settings', settings: { source, spacing } } satisfies ToWorker)
    void readKept()
  }
  worker.postMessage(message)
}

async function read(key: string, name: string, file: Blob) {
  const answer = new Promise<Extract<FromWorker, { type: 'file' }>>((resolve) => fileAnswers.set(key, resolve))
  tell({ type: 'file', key, name, file })
  return answer
}
const replace = (file: AddedFile) => change({ files: state.files.map((f) => (f.key === file.key ? file : f)) })

async function readKept() {
  const kept = (await keptFiles().catch(() => [])).filter(({ key }) => !state.files.some((f) => f.key === key))
  if (!kept.length) return
  change({ files: [...state.files, ...kept.map(({ key, name }) => ({ key, name }))] })
  for (const { key, name, file } of kept) {
    const answer = await read(key, name, file)
    replace(
      'error' in answer
        ? { key, name, error: answer.error }
        : { key, name, cellM: answer.cellM, bounds: answer.bounds },
    )
  }
  redraw()
}

let registered = false
/** Registers the protocol once a page; safe to call each time a map is drawn. */
export function registerGroundTiles() {
  if (registered) return
  registered = true
  const load = ({ url }: { url: string }, abort: AbortController): Promise<{ data: ImageBitmap | ArrayBuffer }> => {
    const [kind, z, x, y] = url.slice(PROTOCOL.length + 3).split('/')
    if (!TILE_KINDS.includes(kind as TileKind)) throw Error(`Not a ground tile: ${url}`)
    const id = ++asked
    return new Promise((resolve, reject) => {
      answers.set(id, (message) => {
        if (message.type !== 'tile') return
        if ('error' in message) reject(Error(message.error))
        else resolve({ data: message.data })
      })
      // The worker finishes it anyway: the heights are wanted again as soon as the map comes back.
      abort.signal.addEventListener('abort', () => {
        answers.delete(id)
        reject(new DOMException('Aborted', 'AbortError'))
      })
      tell({ type: 'tile', id, kind: kind as TileKind, z: Number(z), x: Number(x), y: Number(y) })
    })
  }
  maplibregl.addProtocol(PROTOCOL, load as unknown as Parameters<typeof maplibregl.addProtocol>[1])
}

/** How much of a view each source of LiDAR covers. */
export function lookAt(bounds: [number, number, number, number]): Promise<View> {
  const id = ++asked
  return new Promise((resolve) => {
    answers.set(id, (message) => {
      if (message.type === 'look') resolve(message.view)
    })
    tell({ type: 'look', id, bounds })
  })
}

/** The ground of a view for a GIS. `stop` gives it up; the answer then never comes. */
export function exportGround(request: ExportRequest, onProgress: (done: number, total: number) => void) {
  const id = ++asked
  const answer = new Promise<ExportAnswer>((resolve, reject) => {
    answers.set(id, (message) => {
      if (message.type === 'progress') onProgress(message.done, message.total)
      else if (message.type !== 'export') return
      else if ('error' in message) reject(Error(message.error))
      else resolve(message.answer)
    })
  })
  tell({ type: 'export', id, request })
  return {
    answer,
    stop() {
      if (answers.delete(id)) tell({ type: 'stop', id })
    },
  }
}

export const ground = {
  subscribe(watcher: () => void) {
    watchers.add(watcher)
    return () => {
      watchers.delete(watcher)
    }
  },
  get: () => state,
  set(next: Partial<GroundSettings>) {
    change(next)
    const { source, spacing } = state
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ source, spacing }))
    } catch {
      /* The choice still holds for this session. */
    }
    tell({ type: 'settings', settings: { source, spacing } })
    redraw()
  },
  /** Reads a file and keeps it. One that cannot be used is listed with the reason, and not kept. */
  async add(file: File) {
    // Starting the worker lists what is kept already.
    const key = `${file.name}|${file.size}|${file.lastModified}`
    if (state.files.some((f) => f.key === key && !f.error)) return
    change({ files: [...state.files.filter((f) => f.key !== key), { key, name: file.name }] })
    const answer = await read(key, file.name, file)
    if ('error' in answer) return replace({ key, name: file.name, error: answer.error })
    replace({ key, name: file.name, cellM: answer.cellM, bounds: answer.bounds })
    if (state.source !== 'best') ground.set({ source: 'best' })
    else redraw()
    await keepFile({ key, name: file.name, file }).catch(() =>
      replace({ ...state.files.find((f) => f.key === key)!, error: 'Shown now, but too large to keep for next time.' }),
    )
  },
  async remove(key: string) {
    change({ files: state.files.filter((f) => f.key !== key) })
    tell({ type: 'forget', key })
    redraw()
    await dropFile(key).catch(() => undefined)
  },
}
