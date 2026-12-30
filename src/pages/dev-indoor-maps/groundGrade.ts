/**
 * The 3D ground shaped to meet the buildings.
 *
 * The map's own ground is a smooth surface that knows nothing of them: it covers some sills and terraces and
 * leaves others hanging. `campus-grade.bin` (`groundGradeBuild.ts`) holds, for each half metre round the
 * buildings, how low and how high the ground may be. Each tile is drawn within those as it loads, so all that
 * reads the map's ground stands on the same surface. Slopes and climbs still come from the survey (`campusGround.ts`).
 *
 * Under the buildings the ground goes up to the terraces. With Floor 1 open that stood up behind its walls as a bank of
 * grass, so then `campus-floor-ground.bin` (`floorGroundBuild.ts`) keeps it below the floor.
 */
import * as maplibregl from 'maplibre-gl'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { cancelled } from '../dev-forestry-roads/cooperative'
import { gradeGrid, limitAt } from './groundLimits'
import { groundTile, type GroundAsk } from './groundTiles'
import type { FromGroundWorker, ToGroundWorker } from './groundTiles.worker'

/** About 0.35 m a cell, enough for the edge of a terrace. */
const MAX_ZOOM = 17

/** The highest the ground may be under Floor 1, once a tile has needed it. Kept for `standingHeight`, which can't wait. */
let floorLimit: Uint16Array | undefined
const keepFloor = (limit: Uint16Array) => {
  floorLimit = limit
}

type Tile = Awaited<ReturnType<typeof groundTile>>
interface Waiting {
  ask: GroundAsk
  signal: AbortSignal
  resolve: (tile: Tile | Promise<Tile>) => void
  reject: (error: Error) => void
}
const waiting = new Map<number, Waiting>()
let asked = 0
/** Null once it can't be had, and the page draws the tiles. */
let worker: Worker | null | undefined

function groundWorker() {
  if (worker !== undefined) return worker
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return (worker = null)
  const started = new Worker(new URL('./groundTiles.worker.ts', import.meta.url), { type: 'module' })
  started.onmessage = ({ data }: MessageEvent<FromGroundWorker>) => {
    if ('floor' in data) return keepFloor(data.floor)
    const tile = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) tile?.reject(Error(data.error))
    else tile?.resolve(data.tile)
  }
  // One that did not start, or stopped. What it still owed is drawn here.
  started.onerror = () => {
    started.terminate()
    worker = null
    for (const { ask, signal, resolve } of waiting.values()) resolve(groundTile(ask, keepFloor, signal))
    waiting.clear()
  }
  return (worker = started)
}

function drawnTile(ask: GroundAsk, signal: AbortSignal): Promise<Tile> {
  const target = groundWorker()
  if (!target) return groundTile(ask, keepFloor, signal)
  const tell = (message: ToGroundWorker) => target.postMessage(message)
  const id = asked++
  return new Promise((resolve, reject) => {
    waiting.set(id, { ask, signal, resolve, reject })
    const stop = () => {
      if (!waiting.delete(id)) return
      tell({ id })
      reject(cancelled())
    }
    signal.addEventListener('abort', stop, { once: true })
    tell({ id, ask })
  })
}

const PROTOCOL = 'unbc-ground'
const OPEN = 'open'
maplibregl.addProtocol(PROTOCOL, (async ({ url }: { url: string }, { signal }: AbortController) => {
  const [state, z, x, y] = url.slice(PROTOCOL.length + 3).split('/')
  return { data: await drawnTile({ z: Number(z), x: Number(x), y: Number(y), open: state === OPEN }, signal) }
}) as unknown as Parameters<typeof maplibregl.addProtocol>[1])

const tilesOf = (open: boolean) => [`${PROTOCOL}://${open ? OPEN : 'closed'}/{z}/{x}/{y}`]
/** Mapterhorn's ground with the campus shaped to its buildings. */
export const CAMPUS_DEM = { ...MAPTERHORN_DEM, tiles: tilesOf(false), maxZoom: MAX_ZOOM }

type GroundSource = maplibregl.RasterDEMTileSource
/** MapLibre sets `tiles` a moment after it adds the source, but a link can open Floor 1 at once. */
const addressOf = (source: GroundSource) => source.tiles?.[0] ?? source.serialize().tiles?.[0]
const groundOf = (map: Pick<maplibregl.Map, 'getTerrain' | 'getSource'>) => {
  const id = map.getTerrain()?.source
  const source = id && map.getSource<GroundSource>(id)
  return source && addressOf(source)?.startsWith(PROTOCOL) ? source : undefined
}

/**
 * Takes the ground out from under Floor 1, or puts it back. The tiles on the map stay until their new ones are there.
 * While the map moves it waits for the end of that move: every tile in view is worked out and uploaded again, which
 * held a zoom up just as the floor opened. In the 3D views tried, none of the old ground showed through the floor.
 *
 * The ground under the middle of the map can fall by a storey, and the camera stands on it, so it keeps its height
 * until the next move, whose end finds the ground again without anything on the screen moving. Before the first ground
 * is there the camera is at 0 m, which is no height to keep: held there, it stayed 765 m under the campus.
 */
export function openGround(map: maplibregl.Map, open: boolean) {
  if (!map.isMoving()) return swapGround(map, open)
  const swap = () => swapGround(map, open)
  map.once('moveend', swap)
  return () => void map.off('moveend', swap)
}

function swapGround(map: maplibregl.Map, open: boolean) {
  const source = groundOf(map)
  const tiles = tilesOf(open)
  if (!source || addressOf(source) === tiles[0]) return
  if (map.getCenterClampedToGround() && map.getCenterElevation()) {
    map.setCenterClampedToGround(false)
    map.once('movestart', () => map.setCenterClampedToGround(true))
  }
  source.setTiles(tiles)
}

/** The closed campus's ground at a place, for what stands on it. Nothing where an open floor has taken it away. */
export function standingHeight(map: maplibregl.Map, at: readonly [lng: number, lat: number]) {
  const source = floorLimit && groundOf(map)
  if (floorLimit && source && addressOf(source) === tilesOf(true)[0]) {
    const { west, north, step } = gradeGrid
    if (!Number.isNaN(limitAt(floorLimit, (at[0] - west) / step[0] - 0.5, (north - at[1]) / step[1] - 0.5)))
      return undefined
  }
  return map.queryTerrainElevation([at[0], at[1]]) ?? undefined
}
