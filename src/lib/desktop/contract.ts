/**
 * The desktop bridge: what PGMaps Desktop (`apps/desktop`, Electron) adds to a page as
 * `window.pgmapsDesktop`, and the IPC channels behind it. One wire format for the app's main and
 * preload scripts and for the pages, as T3 Code keeps its desktop contracts in one package.
 *
 * The main process checks every request with the parsers here before it acts: a page is never
 * trusted to send a well-formed request. LidarBC tile URLs pass through `lidarBcTileUrl`.
 * BCDataMapper accepts only named public reads through its own protocol handler.
 *
 * Pure and dependency-free (no DOM, Electron, network or path aliases), with only erasable
 * TypeScript: the desktop app's tests run it on Node directly.
 */

/** Bumped when the bridge changes shape; a page uses only a bridge of this version. */
export const DESKTOP_BRIDGE_VERSION = 3

export const DESKTOP_CHANNELS = {
  diagnostics: 'pgmaps:diagnostics',
  lidarBcFetch: 'pgmaps:lidarbc-fetch',
  lidarBcCancel: 'pgmaps:lidarbc-cancel',
  lidarBcProgress: 'pgmaps:lidarbc-progress',
  lidarBcCacheSummary: 'pgmaps:lidarbc-cache-summary',
  wholeCatchments: 'pgmaps:whole-catchments',
  wholeCatchmentsCancel: 'pgmaps:whole-catchments-cancel',
} as const

/** Hosts serve the app, named BCDataMapper reads and cached LidarBC tiles respectively. */
export const DESKTOP_SCHEME = 'pgmaps'
export const BC_DATA_MAPPER_HOST = 'bcdatamapper'
export const BC_DATA_MAPPER_ORIGIN = `${DESKTOP_SCHEME}://${BC_DATA_MAPPER_HOST}`
export function createBcDataResolver(paths: readonly string[]) {
  const files = new Set(paths.map((name) => '/data/' + name))
  return (path: string) => (files.has(path) ? BC_DATA_MAPPER_ORIGIN + path : null)
}

export const LIDAR_BC_CACHE_HOST = 'lidarbc-cache'
export const LIDAR_BC_CACHE_ORIGIN = `${DESKTOP_SCHEME}://${LIDAR_BC_CACHE_HOST}`

/** Tiles fetched for one load at most: `LOCAL_DEM_MAX_FILES`, what one terrain read takes. */
export const LIDAR_BC_FETCH_MAX_TILES = 12
/** A tile larger than this is refused: the largest 1:20,000 sheets are about 1 GB. */
export const LIDAR_BC_MAX_TILE_BYTES = 2 * 1024 ** 3
/** Crossings measured in one whole-catchment run at most. */
export const WHOLE_CATCHMENTS_MAX_POINTS = 500

type Lonlat = [number, number]

export interface LidarBcFetchRequest {
  /** Chosen by the page; names the progress events and the cancel. */
  requestId: string
  urls: string[]
}

export interface LidarBcFetchedTile {
  url: string
  /** `pgmaps://lidarbc-cache/<sha-256 of the url>.tif`, read by byte range. */
  cacheUrl: string
  bytes: number
  /** Already on disk: no download. */
  fromCache: boolean
}

export interface LidarBcFetchProgress {
  requestId: string
  url: string
  /** The tile's place in the request, from 0. */
  index: number
  count: number
  receivedBytes: number
  /** From the response's length; `null` when it gave none. */
  totalBytes: number | null
  state: 'cached' | 'downloading' | 'done'
}

export interface LidarBcCacheSummary {
  files: number
  bytes: number
  /** Least recently used tiles are removed past this. */
  budgetBytes: number
}

export interface WholeCatchmentsRequest {
  requestId: string
  /** The point the page's metric grid is centred on (`localMetricGrid`). */
  anchor: Lonlat
  points: { id: string; coordinate: Lonlat }[]
}

/** As `WholeCatchmentRun` in the road designer's `wholeCatchments.ts`, plus how far the DEM was read. */
export interface WholeCatchmentsResult {
  cellM: number
  marginM: number
  catchments: { id: string; areaHa: number; atLeast: boolean; snappedM: number }[]
  /** Regional DEM tiles read. */
  tiles: number
}

export interface DesktopDiagnostics {
  app: string
  electron: string
  chromium: string
  platform: string
  arch: string
  mode: 'development' | 'built'
  [key: string]: unknown
}

export interface DesktopBridge {
  version: typeof DESKTOP_BRIDGE_VERSION
  /** Resolve only known public files. This synchronous lookup never makes a request. */
  bcDataUrl(path: string): string | null
  getDiagnostics(): Promise<DesktopDiagnostics>
  lidarBc: {
    /** Downloads the tiles not already on disk, one at a time, and lists where to read each. */
    fetch(request: LidarBcFetchRequest): Promise<LidarBcFetchedTile[]>
    cancel(requestId: string): Promise<void>
    /** Returns the unsubscribe. */
    onProgress(listener: (progress: LidarBcFetchProgress) => void): () => void
    cacheSummary(): Promise<LidarBcCacheSummary>
  }
  wholeCatchments: {
    /** Routes the regional DEM off the page, in the app's utility process. */
    measure(request: WholeCatchmentsRequest): Promise<WholeCatchmentsResult>
    cancel(requestId: string): Promise<void>
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A page-chosen id: short, plain characters only. */
export function parseRequestId(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(raw)) throw Error('Invalid request id.')
  return raw
}

/**
 * The URL if it is a LidarBC DEM tile in the province's object store, else `null`. Only these are
 * ever fetched: https to that host, no port, credentials, query or fragment, a plain path under
 * `/gdwuts/` ending `.tif` or `.tiff`.
 */
export function lidarBcTileUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 512) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname !== 'nrs.objectstore.gov.bc.ca' || url.port) return null
  if (url.username || url.password || url.search || url.hash) return null
  if (!/^\/gdwuts\/[A-Za-z0-9._/-]+\.tiff?$/i.test(url.pathname)) return null
  const parts = url.pathname.slice(1).split('/')
  return parts.some((part) => part === '' || part === '.' || part === '..') ? null : url.href
}

export function parseLidarBcFetchRequest(raw: unknown): LidarBcFetchRequest {
  if (!isObject(raw) || !Array.isArray(raw.urls)) throw Error('Invalid LidarBC request.')
  const requestId = parseRequestId(raw.requestId)
  if (!raw.urls.length || raw.urls.length > LIDAR_BC_FETCH_MAX_TILES)
    throw Error(`Fetch 1 to ${LIDAR_BC_FETCH_MAX_TILES} LidarBC tiles at a time.`)
  const urls = raw.urls.map((url) => {
    const accepted = lidarBcTileUrl(url)
    if (!accepted) throw Error('Only LidarBC DEM tiles in the object store can be fetched.')
    return accepted
  })
  if (new Set(urls).size !== urls.length) throw Error('A LidarBC tile is listed twice.')
  return { requestId, urls }
}

const lonlat = (raw: unknown): Lonlat | null =>
  Array.isArray(raw) &&
  raw.length === 2 &&
  typeof raw[0] === 'number' &&
  typeof raw[1] === 'number' &&
  Number.isFinite(raw[0]) &&
  Number.isFinite(raw[1]) &&
  Math.abs(raw[0]) <= 180 &&
  Math.abs(raw[1]) <= 85
    ? [raw[0], raw[1]]
    : null

export function parseWholeCatchmentsRequest(raw: unknown): WholeCatchmentsRequest {
  if (!isObject(raw) || !Array.isArray(raw.points)) throw Error('Invalid whole-catchment request.')
  const requestId = parseRequestId(raw.requestId)
  const anchor = lonlat(raw.anchor)
  if (!anchor) throw Error('Invalid whole-catchment anchor.')
  if (raw.points.length > WHOLE_CATCHMENTS_MAX_POINTS)
    throw Error(`Measure at most ${WHOLE_CATCHMENTS_MAX_POINTS} crossings at a time.`)
  const points = raw.points.map((point) => {
    const coordinate = isObject(point) ? lonlat(point.coordinate) : null
    if (!isObject(point) || typeof point.id !== 'string' || point.id.length > 200 || !coordinate)
      throw Error('Invalid whole-catchment crossing.')
    return { id: point.id, coordinate }
  })
  return { requestId, anchor, points }
}

/** The cache URL of a fetched tile, if the bridge's answer is one: the page reads nothing else from it. */
export function isLidarBcCacheUrl(raw: unknown): raw is string {
  return typeof raw === 'string' && new RegExp(`^${LIDAR_BC_CACHE_ORIGIN}/[0-9a-f]{64}\\.tiff?$`).test(raw)
}
