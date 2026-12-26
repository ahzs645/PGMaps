/**
 * The 3D ground shaped to meet the buildings.
 *
 * The map's own ground is a smooth surface that knows nothing of them: it covers some sills and terraces and
 * leaves others hanging. `campus-grade.bin` (`groundGradeBuild.ts`) holds, for each half metre round the
 * buildings, how low and how high the ground may be. Each tile is drawn within those as it loads, so all that
 * reads the map's ground stands on the same surface. Slopes and climbs still come from the survey (`campusGround.ts`).
 */
import { gunzipSync } from 'fflate'
import * as maplibregl from 'maplibre-gl'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import gradeUrl from './campus-grade.bin?url'

/** Half a metre a cell, from the north-west corner. */
export const gradeGrid = {
  west: -122.8188,
  north: 53.896,
  step: [0.5 / 65_700, 0.5 / 111_300],
  columns: 1350,
  rows: 1950,
  /** Metres that a packed zero centimetres stands for. Zero itself means no limit. */
  base: 700,
} as const

/** The lowest and the highest the ground may be in each cell, packed as centimetres over `base`. */
export interface Grade {
  low: Uint16Array
  high: Uint16Array
}

/**
 * What a cell is likely to hold: the plane through the three before it, or else its neighbour, or the last height.
 * `campus-grade.bin` keeps only how far each cell is from this, which on even ground is next to nothing.
 */
export function likely(cells: Uint16Array, i: number, last: number) {
  const { columns } = gradeGrid
  const [left, up, corner] = [i % columns ? cells[i - 1] : 0, cells[i - columns] || 0, cells[i - columns - 1] || 0]
  return left && up && corner ? left + up - corner : left || up || last
}

/** One limit out of its packing: the low bytes of the cells, then the high ones. `other` is a limit much like it. */
export function unpacked(bytes: Uint8Array, other?: Uint16Array) {
  const count = gradeGrid.columns * gradeGrid.rows
  if (bytes.length !== count * 2) throw Error('The campus grade does not match its grid.')
  const cells = new Uint16Array(count)
  let last = 0
  for (let i = 0; i < count; i++) {
    const code = bytes[i] | (bytes[count + i] << 8)
    if (!code) continue
    // Odd codes are at or over what was likely, even ones under it.
    const off = code & 1 ? (code - 1) >> 1 : -(code >> 1)
    last = cells[i] = (other?.[i] || likely(cells, i, last)) + off
  }
  return cells
}

export function readGrade(packed: Uint8Array): Grade {
  const bytes = gunzipSync(packed)
  const low = unpacked(bytes.subarray(0, bytes.length / 2))
  return { low, high: unpacked(bytes.subarray(bytes.length / 2), low) }
}

/** A limit between its cells, from those that have one. NaN where the nearest has none. */
function limitAt(cells: Uint16Array, x: number, y: number) {
  const { columns, rows, base } = gradeGrid
  const [i, j] = [Math.floor(x), Math.floor(y)]
  if (i < 0 || j < 0 || i + 1 >= columns || j + 1 >= rows) return NaN
  const at = j * columns + i
  const [u, v] = [x - i, y - j]
  if (!cells[at + (u < 0.5 ? 0 : 1) + (v < 0.5 ? 0 : columns)]) return NaN
  let sum = 0
  let weight = 0
  for (const [cell, share] of [
    [cells[at], (1 - u) * (1 - v)],
    [cells[at + 1], u * (1 - v)],
    [cells[at + columns], (1 - u) * v],
    [cells[at + columns + 1], u * v],
  ]) {
    if (!cell) continue
    sum += share * cell
    weight += share
  }
  return base + sum / weight / 100
}

/** The ground at a place, moved within its limits. */
export function gradedHeight({ low, high }: Grade, lng: number, lat: number, height: number) {
  const { west, north, step } = gradeGrid
  const x = (lng - west) / step[0] - 0.5
  const y = (north - lat) / step[1] - 0.5
  const least = limitAt(low, x, y)
  const most = limitAt(high, x, y)
  if (height < least) height = least
  // Never over a sill or a terrace.
  return height > most ? most : height
}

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
export function gradeTile(grade: Grade, heights: Float32Array, size: number, z: number, x: number, y: number) {
  const across = Array.from({ length: size }, (_, i) => longitude(x + (i + 0.5) / size, z))
  for (let r = 0; r < size; r++) {
    const lat = latitude(y + (r + 0.5) / size, z)
    for (let c = 0; c < size; c++) {
      const i = r * size + c
      heights[i] = gradedHeight(grade, across[c], lat, heights[i])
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

async function groundTile(z: number, x: number, y: number) {
  const dz = Math.max(0, z - SOURCE_ZOOM)
  const url = MAPTERHORN_DEM.tiles[0]
    .replace('{z}', `${z - dz}`)
    .replace('{x}', `${x >> dz}`)
    .replace('{y}', `${y >> dz}`)
  const near = nearCampus(z, x, y)
  if (!dz && !near) return (await fetched(url)).arrayBuffer()
  // Without the limits the ground is still the ground.
  const [source, limits] = await Promise.all([readTile(url), near ? readLimits(gradeUrl).catch(() => null) : null])
  const heights = dz ? enlarged(source, TILE, dz, x, y) : source.slice()
  if (limits) gradeTile(limits, heights, TILE, z, x, y)
  return picture(heights)
}

const PROTOCOL = 'unbc-ground'
maplibregl.addProtocol(PROTOCOL, (async ({ url }: { url: string }) => {
  const [z, x, y] = url.slice(PROTOCOL.length + 3).split('/')
  return { data: await groundTile(Number(z), Number(x), Number(y)) }
}) as unknown as Parameters<typeof maplibregl.addProtocol>[1])

/** Mapterhorn's ground with the campus shaped to its buildings. */
export const CAMPUS_DEM = { ...MAPTERHORN_DEM, tiles: [`${PROTOCOL}://{z}/{x}/{y}`], maxZoom: MAX_ZOOM }
