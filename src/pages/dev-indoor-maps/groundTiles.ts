/**
 * The tiles of the campus's ground (`groundGrade.ts` has what they are for). Working one out takes some 25 ms at the
 * closest zooms, and several come at once as the map moves, so `groundTiles.worker.ts` does it. The page does it
 * itself, in slices, in a browser whose workers have no canvas. No map here.
 */
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { cancelled, runCooperatively, runToCompletion, yieldToHost } from '../dev-forestry-roads/cooperative'
import floorUrl from './campus-floor-ground.bin?url'
import gradeUrl from './campus-grade.bin?url'
import { gradedHeight, gradeGrid, limitAt, readGrade, readLimit, type Grade } from './groundLimits'

const TILE = MAPTERHORN_DEM.tileSize
const SOURCE_ZOOM = MAPTERHORN_DEM.maxZoom

/** The part of a tile that one `dz` zooms further in covers, drawn smoothly between its cells. */
export function enlarged(heights: Float32Array, size: number, dz: number, x: number, y: number) {
  if (!dz) return heights
  const k = 2 ** dz
  const clamp = (n: number) => Math.min(size - 1, Math.max(0, n))
  const row = (from: number) =>
    Array.from({ length: size }, (_, i) => {
      const at = from + (i + 0.5) / k - 0.5
      const first = Math.floor(at)
      const t = at - first
      const shares = [
        t * (-0.5 + t * (1 - 0.5 * t)),
        1 + t * t * (1.5 * t - 2.5),
        t * (0.5 + t * (2 - 1.5 * t)),
        t * t * (0.5 * t - 0.5),
      ]
      return { cells: [-1, 0, 1, 2].map((d) => clamp(first + d)), shares }
    })
  const across = row(((x % k) * size) / k)
  const down = row(((y % k) * size) / k)
  const top = down[0].cells[0]
  const wide = new Float32Array((down[size - 1].cells[3] - top + 1) * size)
  for (let r = 0; r < wide.length / size; r++)
    for (let c = 0; c < size; c++) {
      const { cells, shares } = across[c]
      const at = (r + top) * size
      wide[r * size + c] =
        heights[at + cells[0]] * shares[0] +
        heights[at + cells[1]] * shares[1] +
        heights[at + cells[2]] * shares[2] +
        heights[at + cells[3]] * shares[3]
    }
  const out = new Float32Array(size * size)
  for (let r = 0; r < size; r++) {
    const { cells, shares } = down[r]
    const [a, b, c, d] = cells.map((cell) => (cell - top) * size)
    for (let i = 0; i < size; i++)
      out[r * size + i] =
        wide[a + i] * shares[0] + wide[b + i] * shares[1] + wide[c + i] * shares[2] + wide[d + i] * shares[3]
  }
  return out
}

const longitude = (x: number, z: number) => (x / 2 ** z) * 360 - 180
const latitude = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI

export function nearCampus(z: number, x: number, y: number) {
  const { west, north, step, columns, rows } = gradeGrid
  return (
    longitude(x + 1, z) > west &&
    longitude(x, z) < west + step[0] * columns &&
    latitude(y, z) > north - step[1] * rows &&
    latitude(y + 1, z) < north
  )
}

/** Moves a tile's heights within the limits, in place. */
export const gradeTile = (...from: Parameters<typeof gradeTileSteps>) => runToCompletion(gradeTileSteps(...from))
function* gradeTileSteps(
  grade: Grade,
  heights: Float32Array,
  size: number,
  z: number,
  x: number,
  y: number,
  /** The highest it may be under Floor 1, while that is open. */
  floor?: Uint16Array,
): Generator<void, void> {
  const { west, north, step } = gradeGrid
  const across = Array.from({ length: size }, (_, i) => longitude(x + (i + 0.5) / size, z))
  for (let r = 0; r < size; r++) {
    if (r % 16 === 0) yield
    const lat = latitude(y + (r + 0.5) / size, z)
    for (let c = 0; c < size; c++) {
      const i = r * size + c
      heights[i] = gradedHeight(grade, across[c], lat, heights[i])
      if (!floor) continue
      const most = limitAt(floor, (across[c] - west) / step[0] - 0.5, (north - lat) / step[1] - 0.5)
      if (heights[i] > most) heights[i] = most
    }
  }
}

const picture = async (heights: Float32Array) => {
  const { data } = new ImageData(TILE, TILE)
  for (let i = 0; i < heights.length; i++) {
    const v = Math.round((heights[i] + 32768) * 256)
    data[i * 4] = v >> 16
    data[i * 4 + 1] = (v >> 8) & 255
    data[i * 4 + 2] = v & 255
    data[i * 4 + 3] = 255
  }
  return createImageBitmap(new ImageData(data, TILE, TILE), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
}

const fetched = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw Error(`HTTP ${response.status}`)
  return response
}
/** Keeps an answer that came, so that one that did not is asked for again. */
function once<T>(most: number, ask: (key: string) => Promise<T>) {
  const kept = new Map<string, Promise<T>>()
  return (key: string) => {
    let answer = kept.get(key)
    if (!answer) {
      answer = ask(key)
      kept.set(key, answer)
      answer.catch(() => kept.delete(key))
      if (kept.size > most) kept.delete(kept.keys().next().value!)
    }
    return answer
  }
}

const readLimits = once(1, async (url) => readGrade(new Uint8Array(await (await fetched(url)).arrayBuffer())))
const readFloor = once(1, async (url) => readLimit(new Uint8Array(await (await fetched(url)).arrayBuffer())))
/** A worker has no page to make one in. */
function emptyCanvas() {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(TILE, TILE)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = TILE
  return canvas
}
const readTile = once(8, async (url) => {
  const image = await createImageBitmap(await (await fetched(url)).blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  })
  const context = emptyCanvas().getContext('2d', { willReadFrequently: true }) as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
  context.drawImage(image, 0, 0)
  const { data } = context.getImageData(0, 0, TILE, TILE)
  const heights = new Float32Array(TILE * TILE)
  for (let i = 0; i < heights.length; i++)
    heights[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768
  return heights
})

export interface GroundAsk {
  z: number
  x: number
  y: number
  /** Whether Floor 1 is. */
  open: boolean
}

/** `onFloor` gets the highest that the ground may be under Floor 1, before the first tile that keeps to it. */
export async function groundTile(
  { z, x, y, open }: GroundAsk,
  onFloor: (limit: Uint16Array) => void,
  signal?: AbortSignal,
) {
  const dz = Math.max(0, z - SOURCE_ZOOM)
  const url = MAPTERHORN_DEM.tiles[0]
    .replace('{z}', `${z - dz}`)
    .replace('{x}', `${x >> dz}`)
    .replace('{y}', `${y >> dz}`)
  const near = nearCampus(z, x, y)
  if (!dz && !near) return (await fetched(url)).arrayBuffer()
  // Without the limits the ground is still the ground.
  const [source, limits, floor] = await Promise.all([
    readTile(url),
    near ? readLimits(gradeUrl).catch(() => null) : null,
    near && open ? readFloor(floorUrl).catch(() => undefined) : undefined,
  ])
  if (signal?.aborted) throw cancelled()
  if (floor) onFloor(floor)
  const heights = dz ? enlarged(source, TILE, dz, x, y) : source.slice()
  // Several tiles come at once as the map moves, so none keeps it waiting for long.
  if (limits) await runCooperatively(gradeTileSteps(limits, heights, TILE, z, x, y, floor), { signal })
  await yieldToHost()
  return picture(heights)
}
