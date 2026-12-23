/// <reference lib="webworker" />
/**
 * Makes every ground tile a map asks for (shading, slope, contours, where LiDAR is) off the page's
 * thread, from one set of heights each (`groundTile.ts`).
 *
 * NRCan takes a second or so a tile, so a tile is answered at once with the general elevation and made
 * again when its LiDAR arrives: `sharper` tells the page which tiles to ask for afresh.
 */
import mlcontour from 'maplibre-contour'
import { TERRARIUM_TILE_URL } from '@/lib/forestry/terrain/terrain'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import { fileHeights, openGroundFile, type GroundFile } from './groundFile'
import { formatFor } from '@/lib/geotiff/tiffFormats'
import { writeGeoTiff } from '@/lib/geotiff/writeGeoTiff'
import { albersGrid, BC_ALBERS, emptyGrid, exportContours, placeTile, planExport } from './groundExport'
import type {
  ExportAnswer,
  ExportRequest,
  FromWorker,
  GroundSettings,
  TileKind,
  ToWorker,
  View,
} from './groundMessages'
import {
  besideOf,
  cellM,
  contourSteps,
  COVER_ZOOM,
  coverReaches,
  enlarge,
  GENERAL_ZOOM,
  LIDAR_ZOOM,
  lidarUrl,
  mix,
  only,
  slopePicture,
  terrarium,
  TILE,
  tileAt,
  type Ground,
} from './groundTile'

const post = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, transfer)
let settings: GroundSettings = { source: 'best', spacing: 0 }
const files = new Map<string, GroundFile>()

/** Keeps the last `most` answers, the longest unused going first. */
function memo<T>(most: number) {
  const kept = new Map<string, T>()
  return {
    get(key: string) {
      const value = kept.get(key)
      if (value !== undefined) {
        kept.delete(key)
        kept.set(key, value)
      }
      return value
    },
    set(key: string, value: T) {
      kept.set(key, value)
      if (kept.size > most) kept.delete(kept.keys().next().value!)
    },
    delete: (key: string) => kept.delete(key),
    clear: () => kept.clear(),
  }
}
const keyOf = (z: number, x: number, y: number) => `${z}/${x}/${y}`

// ---- The general elevation

const generalTiles = memo<Promise<Float32Array | null>>(96)
/** A tile of the general elevation, or null where it could not be read. */
function generalTile(z: number, x: number, y: number) {
  const key = keyOf(z, x, y)
  let read = generalTiles.get(key)
  if (!read) {
    read = (async () => {
      const response = await fetch(
        TERRARIUM_TILE_URL.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`),
      )
      if (!response.ok) throw Error(`HTTP ${response.status}`)
      const picture = await createImageBitmap(await response.blob(), {
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none',
      })
      const context = new OffscreenCanvas(TILE, TILE).getContext('2d', { willReadFrequently: true })!
      context.drawImage(picture, 0, 0)
      const { data } = context.getImageData(0, 0, TILE, TILE)
      return Float32Array.from(
        { length: TILE * TILE },
        (_, i) => data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768,
      )
    })().catch(() => {
      generalTiles.delete(key)
      return null
    })
    generalTiles.set(key, read)
  }
  return read
}

async function general(z: number, x: number, y: number) {
  if (z <= GENERAL_ZOOM) return generalTile(z, x, y)
  const dz = z - GENERAL_ZOOM
  const [px, py] = [x >> dz, y >> dz]
  // The tiles beside it only where the part drawn comes near its edge.
  const [i, j, last] = [x - (px << dz), y - (py << dz), (1 << dz) - 1]
  const beside = (at: number) => [...(at === 0 ? [-1] : []), 0, ...(at === last ? [1] : [])]
  const around = new Map<string, Float32Array | null>()
  await Promise.all(
    beside(i).flatMap((dx) =>
      beside(j).map(async (dy) => around.set(`${dx},${dy}`, await generalTile(GENERAL_ZOOM, px + dx, py + dy))),
    ),
  )
  const own = around.get('0,0')
  if (!own) return null
  const clamp = (n: number) => Math.min(TILE - 1, Math.max(0, n))
  return enlarge(
    (c, r) => {
      if (c >= 0 && r >= 0 && c < TILE && r < TILE) return own[r * TILE + c]
      const [dx, dy] = [c < 0 ? -1 : c >= TILE ? 1 : 0, r < 0 ? -1 : r >= TILE ? 1 : 0]
      const next = around.get(`${dx},${dy}`)
      return next ? next[(r - dy * TILE) * TILE + (c - dx * TILE)] : own[clamp(r) * TILE + clamp(c)]
    },
    dz,
    x,
    y,
  )
}

// ---- NRCan's LiDAR

/** Read at once, politely. The newest asked for goes first: it is what the map shows now. */
const LANES = 6
const WAITING = 60
/** After a read that failed, how long until it is tried again. */
const AGAIN_MS = 60_000
type Lidar = { heights: Float32Array | null } | { failedAt: number }
const lidarTiles = memo<Lidar>(160)
const waiting = new Map<string, { tile: [number, number, number]; done: ((read: Lidar) => void)[] }>()
const reading = new Map<string, Promise<Lidar>>()
let failed = false

async function fetchLidar(z: number, x: number, y: number): Promise<Lidar> {
  try {
    const response = await fetch(lidarUrl(z, x, y), { credentials: 'omit' })
    if (!response.ok) throw Error(`HTTP ${response.status}`)
    const { fromArrayBuffer } = await openGeoTiffModule()
    const image = await (await fromArrayBuffer(await response.arrayBuffer())).getImage()
    const [cells] = (await image.readRasters({ samples: [0] })) as unknown as ArrayLike<number>[]
    const [w, h] = [image.getWidth(), image.getHeight()]
    const heights = new Float32Array(TILE * TILE)
    let any = false
    for (let i = 0; i < heights.length; i++) {
      // The service can round a tile to a cell more or less.
      const v = cells[Math.min(h - 1, Math.floor(i / TILE)) * w + Math.min(w - 1, i % TILE)]
      const known = v > -500 && v < 9000
      heights[i] = known ? v : NaN
      any ||= known
    }
    failed = false
    return { heights: any ? heights : null }
  } catch {
    failed = true
    return { failedAt: Date.now() }
  }
}

function next() {
  while (reading.size < LANES && waiting.size) {
    const [key, { tile, done }] = [...waiting].at(-1)!
    waiting.delete(key)
    const read = fetchLidar(...tile)
    reading.set(key, read)
    void read.then((lidar) => {
      reading.delete(key)
      lidarTiles.set(key, lidar)
      for (const tell of done) tell(lidar)
      next()
    })
  }
}

/** A tile's LiDAR if it is in hand. */
function lidarNow(z: number, x: number, y: number) {
  const read = lidarTiles.get(keyOf(z, x, y))
  return read && 'failedAt' in read && Date.now() - read.failedAt > AGAIN_MS ? undefined : read
}
/** A tile's LiDAR, waiting its turn. */
function lidar(z: number, x: number, y: number): Promise<Lidar> {
  const now = lidarNow(z, x, y)
  if (now) return Promise.resolve(now)
  const key = keyOf(z, x, y)
  const under = reading.get(key)
  if (under) return under
  return new Promise((resolve) => {
    const asked = waiting.get(key)
    waiting.delete(key)
    waiting.set(key, { tile: [z, x, y], done: [...(asked?.done ?? []), resolve] })
    if (waiting.size > WAITING) {
      const [oldest, { done }] = waiting.entries().next().value!
      waiting.delete(oldest)
      for (const tell of done) tell({ failedAt: 0 })
    }
    next()
  })
}

/** Where NRCan has LiDAR in a tile about 45 km across. Undefined when it did not answer. */
const covers = memo<Uint8Array>(24)
async function cover(z: number, x: number, y: number) {
  const dz = z - COVER_ZOOM
  const [cx, cy] = [x >> dz, y >> dz]
  const key = keyOf(COVER_ZOOM, cx, cy)
  const kept = covers.get(key)
  if (kept) return kept
  const read = await lidar(COVER_ZOOM, cx, cy)
  if ('failedAt' in read) return undefined
  const mask = new Uint8Array(TILE * TILE)
  if (read.heights) for (let i = 0; i < mask.length; i++) mask[i] = Number.isNaN(read.heights[i]) ? 0 : 1
  covers.set(key, mask)
  return mask
}

let sharper: [number, number, number][] = []
let telling: ReturnType<typeof setTimeout> | undefined
/** Tiles arrive in bunches, and so do the redraws. */
function tellSharper(tile: [number, number, number]) {
  sharper.push(tile)
  telling ??= setTimeout(() => {
    telling = undefined
    post({ type: 'sharper', tiles: sharper })
    sharper = []
  }, 150)
}

/** The LiDAR a tile's ground needs: its own, and round the edge of the LiDAR what the easing starts from. */
type Need = { read: Lidar | undefined; heights: Float32Array | null }
const gaps = (heights: Float32Array | null) => !heights || heights.some(Number.isNaN)
const SIDES = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy] as const)).filter(([dx, dy]) => dx || dy)

async function needOf(z: number, x: number, y: number): Promise<Need> {
  let read = lidarNow(z, x, y)
  if (!read) {
    const mask = covers.get(keyOf(COVER_ZOOM, x >> (z - COVER_ZOOM), y >> (z - COVER_ZOOM)))
    if (mask && !coverReaches(mask, z, x, y)) read = { heights: null }
  }
  return { read, heights: read && 'heights' in read ? read.heights : null }
}

const fresh = (key: string) => {
  grounds.delete(key)
  making.delete(key)
}
const seeking = new Set<string>()
/** Reads the LiDAR a tile wants behind the answer already given, and has it asked for again. */
async function seek(z: number, x: number, y: number) {
  const key = keyOf(z, x, y)
  if (seeking.has(key)) return
  seeking.add(key)
  const reach = async (tx: number, ty: number) => {
    const mask = await cover(z, tx, ty)
    // An outline that did not come does not stop the tile being asked for itself.
    if (mask && !coverReaches(mask, z, tx, ty)) return null
    const read = await lidar(z, tx, ty)
    return 'heights' in read ? read.heights : null
  }
  const own = await reach(x, y)
  if (own) {
    fresh(key)
    tellSharper([z, x, y])
  }
  if (gaps(own)) {
    const mask = await cover(z, x, y)
    // The outline is read with a cell to spare, about 180 m: past the furthest the easing goes.
    if (!mask || coverReaches(mask, z, x, y)) {
      const beside = await Promise.all(SIDES.map(([dx, dy]) => reach(x + dx, y + dy)))
      if (beside.some(Boolean)) {
        fresh(key)
        tellSharper([z, x, y])
      }
    }
  }
  seeking.delete(key)
}

// ---- One tile's ground

const grounds = memo<Ground>(120)
/** Being made now: a contour tile and the ones beside it ask for the same ground at once. */
const making = new Map<string, Promise<Ground>>()
const touches = ({ bounds: [w, s, e, n] }: GroundFile, z: number, x: number, y: number) => {
  const [[x0, y0], [x1, y1]] = [tileAt(w, n, z), tileAt(e, s, z)]
  return x1 >= x && x0 <= x + 1 && y1 >= y && y0 <= y + 1
}

const fileTiles = memo<Promise<Float32Array | null>>(160)
function ownFile(z: number, x: number, y: number) {
  if (![...files.values()].some((file) => touches(file, z, x, y))) return null
  const key = keyOf(z, x, y)
  const read = fileTiles.get(key) ?? readOwnFile(z, x, y)
  fileTiles.set(key, read)
  return read
}
async function readOwnFile(z: number, x: number, y: number) {
  let out: Float32Array | null = null
  for (const file of files.values()) {
    if (!touches(file, z, x, y)) continue
    const heights = await fileHeights(file, z, x, y).catch(() => null)
    if (!heights) continue
    // The file added last wins where two overlap.
    if (out) for (let i = 0; i < out.length; i++) heights[i] = Number.isNaN(heights[i]) ? out[i] : heights[i]
    out = heights
  }
  return out
}

async function ground(z: number, x: number, y: number): Promise<Ground> {
  const key = keyOf(z, x, y)
  const kept = grounds.get(key) ?? making.get(key)
  if (kept) return kept
  const made = makeGround(z, x, y).finally(() => making.get(key) === made && making.delete(key))
  making.set(key, made)
  return made
}
/** `keep` false for an export, whose choice of ground may not be the map's. */
async function makeGround(z: number, x: number, y: number, source = settings.source, keep = true): Promise<Ground> {
  const key = keyOf(z, x, y)
  const mixed = source === 'best' && z >= LIDAR_ZOOM
  const began = turn
  const [coarse, file, own] = await Promise.all([
    general(z, x, y),
    mixed ? ownFile(z, x, y) : null,
    mixed ? needOf(z, x, y) : null,
  ])
  const cell = cellM(z, y)
  let missing = mixed && !own!.read
  let beside: ReturnType<typeof besideOf>
  if (mixed && coarse && own!.read && gaps(own!.heights) && gaps(file)) {
    const off = new Map<string, Float32Array>()
    await Promise.all(
      SIDES.map(async ([dx, dy]) => {
        const [tx, ty] = [x + dx, y + dy]
        const { read, heights } = await needOf(z, tx, ty)
        missing ||= !read
        const added = await ownFile(z, tx, ty)
        if (!heights && !added) return
        const low = await general(z, tx, ty)
        if (low)
          off.set(
            `${dx},${dy}`,
            low.map((g, i) => (added && !Number.isNaN(added[i]) ? added[i] : (heights?.[i] ?? NaN)) - g),
          )
      }),
    )
    beside = besideOf(cell, (dx, dy) => off.get(`${dx},${dy}`) ?? null)
  }
  const made = mix(coarse, own?.heights ?? null, file, cell, beside)
  if (!keep) return made
  if (missing) void seek(z, x, y)
  // One that is still waiting on something, or whose LiDAR did not come, is not kept as the answer.
  if (coarse && !missing && !(own?.read && 'failedAt' in own.read) && began === turn) grounds.set(key, made)
  return made
}

const picture = (pixels: Uint8ClampedArray) =>
  createImageBitmap(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, TILE, TILE), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  })

async function contours(z: number, x: number, y: number, fine: boolean): Promise<ArrayBuffer> {
  if (fine && (settings.source !== 'best' || z < LIDAR_ZOOM)) return new ArrayBuffer(0)
  const manager = new mlcontour.LocalDemManager({
    demUrlPattern: '{z}/{x}/{y}',
    cacheSize: 1,
    encoding: 'terrarium',
    maxzoom: z,
    timeoutMs: 60_000,
  })
  // Its own heights in place of a download: the tile and the eight round it, so lines meet.
  manager.fetchAndParseTile = async (tz, tx, ty) => ({
    width: TILE,
    height: TILE,
    data: only(await ground(tz, tx, ty), fine),
  })
  const levels = contourSteps(z, fine, settings.spacing)
  const tile = await manager.fetchContourTile(z, x, y, { levels, contourLayer: 'contours' }, new AbortController())
  return tile.arrayBuffer
}

/** Where the LiDAR is, tinted: NRCan's from its own outline, an added file's from the file. */
async function coverage(z: number, x: number, y: number) {
  const pixels = new Uint8ClampedArray(TILE * TILE * 4)
  // Up close the outline is too coarse, so the tile's own heights take over as they come.
  const read = z < LIDAR_ZOOM ? await lidar(z, x, y) : lidarNow(z, x, y)
  const mask = read && 'heights' in read ? undefined : await cover(z, x, y)
  if (z >= LIDAR_ZOOM && !read && mask && coverReaches(mask, z, x, y)) void seek(z, x, y)
  const heights = read && 'heights' in read ? read.heights : null
  const file = await ownFile(z, x, y)
  const k = 2 ** (z - COVER_ZOOM)
  for (let i = 0; i < TILE * TILE; i++) {
    const [c, r] = [i % TILE, Math.floor(i / TILE)]
    const there = mask
      ? mask[Math.floor(((y % k) * TILE + r) / k) * TILE + Math.floor(((x % k) * TILE + c) / k)]
      : heights && !Number.isNaN(heights[i])
    if (there || (file && !Number.isNaN(file[i]))) pixels.set([37, 99, 235, 255], i * 4)
  }
  return picture(pixels)
}

async function tile(kind: TileKind, z: number, x: number, y: number) {
  if (kind === 'coverage') return coverage(z, x, y)
  if (kind === 'general' || kind === 'lidar') return contours(z, x, y, kind === 'lidar')
  const made = await ground(z, x, y)
  return picture(kind === 'heights' ? terrarium(made) : slopePicture(made, cellM(z, y)))
}

/** What of a view each source covers, from places spread evenly over it. */
async function look([west, south, east, north]: [number, number, number, number]): Promise<View> {
  const n = 12
  let [nrcan, own, unread] = [0, 0, 0]
  for (let i = 0; i < n * n; i++) {
    const lng = west + (((i % n) + 0.5) * (east - west)) / n
    const lat = south + ((Math.floor(i / n) + 0.5) * (north - south)) / n
    if ([...files.values()].some(({ bounds: b }) => lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3])) own++
    const [x, y] = tileAt(lng, lat, COVER_ZOOM)
    const mask = await cover(COVER_ZOOM, Math.floor(x), Math.floor(y))
    if (!mask) unread++
    else if (mask[Math.floor((y % 1) * TILE) * TILE + Math.floor((x % 1) * TILE)]) nrcan++
  }
  return { nrcan: nrcan / n ** 2, own: own / n ** 2, unread: unread > 0 || failed }
}

// ---- Taking the ground out to a GIS

/** An export waits for every tile, and says so when one does not come: a gap would pass for flat fact. */
const stopped = new Set<number>()

async function lidarSure(z: number, x: number, y: number) {
  for (let turn = 0; turn < 3; turn++) {
    const kept = lidarTiles.get(keyOf(z, x, y))
    if (kept && 'failedAt' in kept) lidarTiles.delete(keyOf(z, x, y))
    const read = await lidar(z, x, y)
    if ('heights' in read) return read.heights
  }
  throw Error('NRCan’s LiDAR did not answer. Try again, or export the general elevation.')
}
/** Reads all the LiDAR a tile's ground is made from. */
async function readLidar(z: number, x: number, y: number) {
  const read = async (tx: number, ty: number) => {
    const dz = z - COVER_ZOOM
    if (!covers.get(keyOf(COVER_ZOOM, tx >> dz, ty >> dz))) await lidarSure(COVER_ZOOM, tx >> dz, ty >> dz)
    const mask = await cover(z, tx, ty)
    return mask && !coverReaches(mask, z, tx, ty) ? null : lidarSure(z, tx, ty)
  }
  const file = await ownFile(z, x, y)
  if (file && !gaps(file)) return
  if (gaps(await read(x, y))) await Promise.all(SIDES.map(([dx, dy]) => read(x + dx, y + dy)))
}

/** Tiles made at once; each can ask for nine of NRCan's, and only `WAITING` may queue. */
const EXPORT_LANES = 4
async function exportGround(id: number, { bounds, source, what }: ExportRequest): Promise<ExportAnswer | null> {
  const plan = planExport(bounds, source)
  if (!plan) throw Error('This view is too wide to export. Zoom in.')
  const grid = emptyGrid(plan)
  const queue = [...plan.tiles]
  let done = 0
  const lane = async () => {
    for (let next = queue.shift(); next && !stopped.has(id); next = queue.shift()) {
      const [x, y] = next
      if (source !== 'general') await readLidar(plan.z, x, y)
      if (source !== 'lidar' && !(await general(plan.z, x, y)))
        throw Error('The general elevation did not answer. Try again.')
      placeTile(grid, await makeGround(plan.z, x, y, source === 'general' ? 'general' : 'best', false), x, y)
      post({ type: 'progress', id, done: ++done, total: plan.tiles.length })
    }
  }
  try {
    await Promise.all(Array.from({ length: EXPORT_LANES }, lane))
  } catch (error) {
    queue.length = 0
    throw error
  }
  if (stopped.delete(id)) return null
  if (what !== 'heights') return { lines: exportContours(grid, source, what.contours) }
  const { values, width, height, west, north, cell } = albersGrid(grid, source)
  if (values.every(Number.isNaN)) throw Error('There is no LiDAR in this view.')
  const tiff = writeGeoTiff(
    {
      values: values.map((v) => (Number.isNaN(v) ? -32767 : v)),
      width,
      height,
      west,
      north,
      cellX: cell,
      cellY: cell,
      epsg: BC_ALBERS,
      nodata: -32767,
      description: 'Ground elevation',
      unit: 'm',
    },
    formatFor('elevation', 'deflate'),
  )
  return { tiff: tiff as Uint8Array<ArrayBuffer> }
}

/** What was made from other choices or files is no answer any more. */
let turn = 0
function forgetGround() {
  turn++
  grounds.clear()
  making.clear()
  fileTiles.clear()
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  switch (data.type) {
    case 'settings':
      if (data.settings.source !== settings.source) forgetGround()
      settings = data.settings
      return
    case 'tile':
      try {
        const made = await tile(data.kind, data.z, data.x, data.y)
        post({ type: 'tile', id: data.id, data: made }, [made])
      } catch (error) {
        post({ type: 'tile', id: data.id, error: String(error) })
      }
      return
    case 'stop':
      stopped.add(data.id)
      return
    case 'export':
      try {
        const answer = await exportGround(data.id, data.request)
        if (answer)
          post(
            { type: 'export', id: data.id, answer },
            'tiff' in answer ? [answer.tiff.buffer] : answer.lines.flatMap(({ lines }) => lines.map((l) => l.buffer)),
          )
      } catch (error) {
        post({ type: 'export', id: data.id, error: error instanceof Error ? error.message : String(error) })
      }
      return
    case 'look':
      post({ type: 'look', id: data.id, view: await look(data.bounds) })
      return
    case 'file':
      try {
        const file = await openGroundFile(data.file, data.name)
        files.set(data.key, file)
        forgetGround()
        post({ type: 'file', key: data.key, bounds: file.bounds, cellM: file.cellM })
      } catch (error) {
        post({ type: 'file', key: data.key, error: error instanceof Error ? error.message : String(error) })
      }
      return
    case 'forget':
      files.delete(data.key)
      forgetGround()
  }
}
