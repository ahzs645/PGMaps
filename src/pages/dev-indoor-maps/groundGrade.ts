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
import { runCooperatively, runToCompletion, yieldToHost } from '../dev-forestry-roads/cooperative'
import floorUrl from './campus-floor-ground.bin?url'
import gradeUrl from './campus-grade.bin?url'
import { gradedHeight, gradeGrid, limitAt, readGrade, readLimit, type Grade } from './groundLimits'

const TILE = MAPTERHORN_DEM.tileSize
const SOURCE_ZOOM = MAPTERHORN_DEM.maxZoom
/** About 0.35 m a cell, enough for the edge of a terrace. */
const MAX_ZOOM = 17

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
/** Kept for `standingHeight`, which can't wait. */
let floorLimit: Uint16Array | undefined
const readFloor = once(1, async (url) => {
  floorLimit = readLimit(new Uint8Array(await (await fetched(url)).arrayBuffer()))
  return floorLimit
})
const readTile = once(8, async (url) => {
  const image = await createImageBitmap(await (await fetched(url)).blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  })
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = TILE
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(image, 0, 0)
  const { data } = context.getImageData(0, 0, TILE, TILE)
  const heights = new Float32Array(TILE * TILE)
  for (let i = 0; i < heights.length; i++)
    heights[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768
  return heights
})

async function groundTile(z: number, x: number, y: number, open: boolean) {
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
  const heights = dz ? enlarged(source, TILE, dz, x, y) : source.slice()
  // Several tiles come at once as the map moves, so none keeps it waiting for long.
  if (limits) await runCooperatively(gradeTileSteps(limits, heights, TILE, z, x, y, floor))
  await yieldToHost()
  return picture(heights)
}

const PROTOCOL = 'unbc-ground'
const OPEN = 'open'
maplibregl.addProtocol(PROTOCOL, (async ({ url }: { url: string }) => {
  const [state, z, x, y] = url.slice(PROTOCOL.length + 3).split('/')
  return { data: await groundTile(Number(z), Number(x), Number(y), state === OPEN) }
}) as unknown as Parameters<typeof maplibregl.addProtocol>[1])

const tilesOf = (open: boolean) => [`${PROTOCOL}://${open ? OPEN : 'closed'}/{z}/{x}/{y}`]
/** Mapterhorn's ground with the campus shaped to its buildings. */
export const CAMPUS_DEM = { ...MAPTERHORN_DEM, tiles: tilesOf(false), maxZoom: MAX_ZOOM }

type GroundSource = maplibregl.RasterDEMTileSource
const groundOf = (map: Pick<maplibregl.Map, 'getTerrain' | 'getSource'>) => {
  const id = map.getTerrain()?.source
  const source = id && map.getSource<GroundSource>(id)
  return source && source.tiles?.[0]?.startsWith(PROTOCOL) ? source : undefined
}

/**
 * Takes the ground out from under Floor 1, or puts it back. The tiles on the map stay until their new ones are there.
 * The ground under the middle of the map can fall by a storey, and the camera stands on it, so it keeps its height
 * until the next move, whose end finds the ground again without anything on the screen moving.
 */
export function openGround(map: maplibregl.Map, open: boolean) {
  const source = groundOf(map)
  const tiles = tilesOf(open)
  if (!source || source.tiles[0] === tiles[0]) return
  if (map.getCenterClampedToGround()) {
    map.setCenterClampedToGround(false)
    map.once('movestart', () => map.setCenterClampedToGround(true))
  }
  source.setTiles(tiles)
}

/** The closed campus's ground at a place, for what stands on it. Nothing where an open floor has taken it away. */
export function standingHeight(map: maplibregl.Map, at: readonly [lng: number, lat: number]) {
  if (floorLimit && groundOf(map)?.tiles[0] === tilesOf(true)[0]) {
    const { west, north, step } = gradeGrid
    if (!Number.isNaN(limitAt(floorLimit, (at[0] - west) / step[0] - 0.5, (north - at[1]) / step[1] - 0.5)))
      return undefined
  }
  return map.queryTerrainElevation([at[0], at[1]]) ?? undefined
}
