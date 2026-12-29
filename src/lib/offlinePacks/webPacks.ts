/**
 * Offline packs on the web (docs/offline-packs.md, **The web**): the same pack model as PGMaps Field,
 * kept in the browser. A web pack holds the area's Terrarium elevation tiles and, if asked, the
 * avalanche and weather snapshots. Slope, aspect, shade and the other terrain layers are not kept:
 * the toolkit's terrain analysis works them out in the browser from the elevation tiles, offline too.
 *
 * Where things live:
 * - The manifest (`Pack`) and its bookkeeping are one `WebPackRecord` per pack in IndexedDB
 *   (`WEB_PACK_DATABASE`, store `WEB_PACK_STORE`).
 * - Each elevation tile is one entry of the Cache Storage cache `WEB_PACK_CACHE`, under the tile's own
 *   address, so the service worker answers the maps' own requests for it (`public/sw.js`, `keptTile`).
 *   A tile two packs share is kept once and removed with the last pack that names it.
 * - Each snapshot file is an entry under `/__packs/<id>/<file>`, generation-named as on the phone.
 *
 * `WEB_PACK_CACHE` is outside the service worker's own families, so `relieveStorage` never trims a pack
 * and a new `sw.js` never deletes one.
 *
 * Pure: no DOM, network or storage access.
 */
import { planPack, selectorShape } from './coverage'
import { resourceFreshness } from './expiry'
import { orphanFiles, parseGenerationFile } from './generation'
import {
  PACK_FORMAT,
  PACK_MAX_BYTES,
  PACK_SOURCES,
  TERRARIUM_PACK_URL,
  validPack,
  type Pack,
  type PackRequest,
  type PackResource,
  type PackSelector,
} from './model'

export const WEB_PACK_CACHE = 'pgmaps-packs-v1'
export const WEB_PACK_DATABASE = 'pgmaps-packs-v1'
export const WEB_PACK_STORE = 'packs'
/** The elevation resource's name in the manifest. Its tiles are entries under their own addresses, not one file. */
export const WEB_ELEVATION_FILE = 'elevation.tiles'
/** Header on every stored entry giving its size, so a resumed download can add up what it holds without reading it. */
export const PACK_BYTES_HEADER = 'x-pgmaps-pack-bytes'

export type WebSnapshot = 'avalanche' | 'weather'

/** What a person chose beside the elevation tiles, which every web pack holds. */
export interface WebPackContents {
  avalanche?: boolean
  weather?: boolean
}

export function webPackRequest(contents: WebPackContents): PackRequest {
  return { elevation: true, avalanche: !!contents.avalanche, weather: !!contents.weather }
}

export function terrariumTileUrl(tile: { z: number; x: number; y: number }) {
  return TERRARIUM_PACK_URL.replace('{z}', String(tile.z)).replace('{x}', String(tile.x)).replace('{y}', String(tile.y))
}

export interface WebPackPlan {
  /** Elevation tile addresses in tile-id order. */
  tileUrls: string[]
  minZoom: number
  maxZoom: number
  snapshots: WebSnapshot[]
  estimateBytes: number
  /** Why the area cannot be downloaded, if it cannot. */
  problem?: string
}

/** The tiles and snapshots a selection keeps, with the size estimate and the first limit it breaks. */
export function planWebPack(selector: PackSelector, contents: WebPackContents): WebPackPlan {
  const plan = planPack(selector, webPackRequest(contents))
  const elevation = plan.sources.find((s) => s.source === 'elevation')!
  return {
    tileUrls: elevation.tiles.map(terrariumTileUrl),
    minZoom: PACK_SOURCES.elevation.minZoom!,
    maxZoom: PACK_SOURCES.elevation.maxZoom!,
    snapshots: plan.sources.map((s) => s.source).filter((s): s is WebSnapshot => s === 'avalanche' || s === 'weather'),
    estimateBytes: plan.estimateBytes,
    problem: plan.problem ?? (elevation.count ? undefined : 'This area has no size. Choose a larger one.'),
  }
}

/** `partial` from the moment a download starts until its manifest is complete; `ready` after. */
export type WebPackState = 'partial' | 'ready'

export interface WebPackRecord {
  pack: Pack
  contents: WebPackContents
  /** Every elevation tile the pack needs, written before the first is fetched, so a tile never outlives its pack. */
  tiles: string[]
  /** Tiles the host has none of (no data there); not counted as missing from the pack. */
  missing: string[]
  state: WebPackState
  /** Bytes held so far (the elevation tiles, then the snapshots). */
  bytes: number
  /**
   * A refresh under way, saved before it writes its first file: the generation it writes and when it began.
   * Tidying (in any tab) leaves files above the committed generation alone while the mark is fresh
   * (`REFRESH_MARK_MS`); the refresh clears it with its commit, or when it fails or is paused.
   */
  refreshing?: { generation: number; since: string }
}

/**
 * How long a refresh's mark protects its files. A refresh fetches a few small forecasts, so a mark older than
 * this is from a page closed midway; its files are then orphans, and a refresh still running checks that its
 * files are there before it commits (`packDownload.ts`).
 */
export const REFRESH_MARK_MS = 15 * 60_000

const validMark = (v: unknown) => {
  if (v === undefined) return true
  if (!v || typeof v !== 'object') return false
  const mark = v as Record<string, unknown>
  return (
    Number.isSafeInteger(mark.generation) &&
    (mark.generation as number) > 1 &&
    typeof mark.since === 'string' &&
    !Number.isNaN(Date.parse(mark.since))
  )
}

const isUrlList = (v: unknown, max: number): v is string[] =>
  Array.isArray(v) && v.length <= max && v.every((s) => typeof s === 'string' && s.length <= 300)

export function validWebPackRecord(value: unknown): value is WebPackRecord {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  const contents = v.contents as Record<string, unknown> | null
  return (
    validPack(v.pack) &&
    !!contents &&
    typeof contents === 'object' &&
    (contents.avalanche === undefined || typeof contents.avalanche === 'boolean') &&
    (contents.weather === undefined || typeof contents.weather === 'boolean') &&
    isUrlList(v.tiles, 4 * 1600) &&
    isUrlList(v.missing, 4 * 1600) &&
    (v.state === 'partial' || v.state === 'ready') &&
    typeof v.bytes === 'number' &&
    Number.isFinite(v.bytes) &&
    v.bytes >= 0 &&
    validMark(v.refreshing)
  )
}

/** A pack about to be downloaded: its manifest without resources, and every tile it will fetch. */
export function newWebPack(options: {
  id: string
  name: string
  selector: PackSelector
  contents: WebPackContents
  now: Date
}): WebPackRecord {
  const plan = planWebPack(options.selector, options.contents)
  if (plan.problem) throw Error(plan.problem)
  return {
    pack: {
      format: PACK_FORMAT,
      id: options.id,
      name: options.name.slice(0, 100),
      selector: options.selector,
      bounds: selectorShape(options.selector).bounds,
      createdAt: options.now.toISOString(),
      generation: 1,
      budgetBytes: PACK_MAX_BYTES,
      resources: [],
    },
    contents: { avalanche: !!options.contents.avalanche, weather: !!options.contents.weather },
    tiles: plan.tileUrls,
    missing: [],
    state: 'partial',
    bytes: 0,
  }
}

/** The elevation resource for tiles already held: `bytes` across `held` tiles. */
export function elevationResource(held: number, bytes: number, fetchedAt: Date): PackResource {
  const info = PACK_SOURCES.elevation
  return {
    source: 'elevation',
    kind: 'tiles',
    file: WEB_ELEVATION_FILE,
    bytes,
    tiles: held,
    minZoom: info.minZoom,
    maxZoom: info.maxZoom,
    revision: 'aws-terrarium',
    fetchedAt: fetchedAt.toISOString(),
    credit: info.credit,
    licence: info.licence,
  }
}

/**
 * The finished record: the elevation resource first, then the snapshots, in the pack's own order.
 * Writing it is the commit (the manifest goes last, `generation.ts`).
 */
export function readyWebPack(
  record: WebPackRecord,
  elevation: PackResource,
  snapshots: readonly PackResource[],
  missing: readonly string[],
): WebPackRecord {
  const resources = [elevation, ...snapshots]
  return {
    ...record,
    pack: { ...record.pack, resources },
    missing: [...missing],
    state: 'ready',
    bytes: resources.reduce((n, r) => n + r.bytes, 0),
  }
}

/** A refreshed record: the new manifest from `nextGeneration`, the rest carried over, the refresh's mark cleared. */
export function withManifest(record: WebPackRecord, pack: Pack): WebPackRecord {
  return withoutRefreshMark({ ...record, pack, bytes: pack.resources.reduce((n, r) => n + r.bytes, 0) })
}

/** The record marked as refreshing into its next generation from `now`; saved before the first new file is written. */
export function markRefreshing(record: WebPackRecord, now: Date): WebPackRecord {
  return { ...record, refreshing: { generation: record.pack.generation + 1, since: now.toISOString() } }
}

export function withoutRefreshMark(record: WebPackRecord): WebPackRecord {
  const copy = { ...record }
  delete copy.refreshing
  return copy
}

/** Whether a record's refresh mark still protects its files at `now`. */
export function refreshUnderWay(record: WebPackRecord, now: Date): boolean {
  if (!record.refreshing) return false
  // A mark dated ahead of `now` (a clock put back) protects no longer than one dated now.
  return Math.abs(now.getTime() - Date.parse(record.refreshing.since)) < REFRESH_MARK_MS
}

/** Tiles of a removed pack that no remaining pack names, safe to delete. */
export function tilesToDelete(removed: readonly string[], remaining: readonly WebPackRecord[]): string[] {
  const kept = new Set(remaining.flatMap((r) => r.tiles))
  return [...new Set(removed)].filter((url) => !kept.has(url))
}

/** The path a pack's file is stored under, before the site's base is put in front. */
export function packFilePath(id: string, file: string) {
  return `/__packs/${encodeURIComponent(id)}/${encodeURIComponent(file)}`
}

/** The pack and file a stored path names, or undefined for a tile address. */
export function parsePackFilePath(pathname: string): { id: string; file: string } | undefined {
  const match = /\/__packs\/([^/]+)\/([^/]+)$/.exec(pathname)
  if (!match) return
  try {
    return { id: decodeURIComponent(match[1]), file: decodeURIComponent(match[2]) }
  } catch {
    return
  }
}

/**
 * What the pack cache holds that no pack names: tiles of a pack removed or cancelled midway, files of
 * a pack gone, and the next generation of a refresh that stopped before its manifest was written.
 * A refresh under way at `now` (`refreshUnderWay`, in this tab or another) keeps the files above its
 * committed generation. `keys` are the cache's entries as `{ url, pathname }`.
 */
export function orphanEntries(
  keys: readonly { url: string; pathname: string }[],
  records: readonly WebPackRecord[],
  now: Date,
): string[] {
  const tiles = new Set(records.flatMap((r) => r.tiles))
  const byId = new Map(records.map((r) => [r.pack.id, r]))
  const listing = new Map<string, string[]>()
  const orphans: string[] = []
  const fileUrl = new Map<string, string>()
  for (const key of keys) {
    const file = parsePackFilePath(key.pathname)
    if (!file) {
      if (!tiles.has(key.url)) orphans.push(key.url)
      continue
    }
    const record = byId.get(file.id)
    if (!record) {
      orphans.push(key.url)
      continue
    }
    listing.set(file.id, [...(listing.get(file.id) ?? []), file.file])
    fileUrl.set(`${file.id}/${file.file}`, key.url)
  }
  for (const [id, files] of listing) {
    const record = byId.get(id)!
    // A partial pack names no files yet; its snapshots are written just before it is committed.
    if (record.state !== 'ready') continue
    const refreshing = refreshUnderWay(record, now)
    for (const name of orphanFiles(record.pack, files)) {
      if (refreshing && (parseGenerationFile(name)?.generation ?? 0) > record.pack.generation) continue
      orphans.push(fileUrl.get(`${id}/${name}`)!)
    }
  }
  return orphans
}

/** What a ready pack is missing from the cache: tiles (not counting those the host has none of) and files. */
export function packGaps(record: WebPackRecord, held: ReadonlySet<string>, fileHeld: (file: string) => boolean) {
  const missing = new Set(record.missing)
  return {
    tiles: record.tiles.filter((url) => !missing.has(url) && !held.has(url)).length,
    files: record.pack.resources.filter((r) => r.kind === 'snapshot' && !fileHeld(r.file)).map((r) => r.source),
  }
}

/** Room left once a download of `estimateBytes` is added, with a margin for the estimate being low. */
export const QUOTA_MARGIN = 1.25
/** The service worker gives up viewed tiles and data files past this share (`STORAGE_PRESSURE_SHARE` in `sw.js`). */
const PRESSURE_SHARE = 0.8

export function quotaCheck(
  estimateBytes: number,
  estimate: { usage?: number; quota?: number },
): { problem?: string; warning?: string } {
  const { usage, quota } = estimate
  if (!Number.isFinite(usage) || !Number.isFinite(quota) || !quota) return {}
  const after = usage! + estimateBytes * QUOTA_MARGIN
  if (after > quota)
    return { problem: 'This browser does not have room for this area. Free some space or choose a smaller area.' }
  if (after > quota * PRESSURE_SHARE)
    return {
      warning: 'This takes the site near its storage allowance: map tiles you viewed will be given up to make room.',
    }
  return {}
}

export type BadgeTone = 'neutral' | 'info' | 'warning' | 'danger'
export interface PackBadge {
  source: 'pack' | 'avalanche' | 'weather' | 'tiles'
  tone: BadgeTone
  label: string
  /** True when what it marks is past its date: drawn grey, never in a forecast's colours. */
  expired?: boolean
}

/**
 * The marks a pack's row carries at `now`: unfinished, missing tiles, and each snapshot's state with
 * its date. An expired avalanche forecast is grey with the date it was valid until; a weather
 * snapshot past three hours is an "Old forecast".
 */
export function packBadges(
  record: WebPackRecord,
  now: Date,
  format: (iso: string) => string,
  gaps?: { tiles: number; files: readonly string[] },
): PackBadge[] {
  const badges: PackBadge[] = []
  if (record.state === 'partial') badges.push({ source: 'pack', tone: 'warning', label: 'Not finished' })
  else if (gaps && (gaps.tiles || gaps.files.length))
    badges.push({
      source: 'tiles',
      tone: 'danger',
      label: gaps.tiles ? `${gaps.tiles} ${gaps.tiles === 1 ? 'tile' : 'tiles'} missing` : 'Forecast file missing',
    })
  for (const r of record.pack.resources) {
    const freshness = resourceFreshness(r, now)
    if (r.source === 'avalanche') {
      if (!r.expiresAt) badges.push({ source: 'avalanche', tone: 'neutral', label: 'No avalanche forecast here' })
      else if (freshness === 'expired')
        badges.push({
          source: 'avalanche',
          tone: 'neutral',
          label: `Avalanche forecast expired · was valid until ${format(r.expiresAt)}`,
          expired: true,
        })
      else
        badges.push({
          source: 'avalanche',
          tone: 'info',
          label: `Avalanche forecast valid until ${format(r.expiresAt)}`,
        })
    }
    if (r.source === 'weather') {
      if (freshness === 'expired')
        badges.push({ source: 'weather', tone: 'neutral', label: `Weather forecast ended`, expired: true })
      else if (freshness === 'stale')
        badges.push({ source: 'weather', tone: 'warning', label: `Old forecast · fetched ${format(r.fetchedAt)}` })
      else badges.push({ source: 'weather', tone: 'info', label: `Weather fetched ${format(r.fetchedAt)}` })
    }
  }
  return badges
}

const metresText = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`)

/** How the area was chosen, in a few words. */
export function selectorLabel(selector: PackSelector) {
  switch (selector.kind) {
    case 'bounds':
      return 'Map view'
    case 'polygon':
      return 'Drawn area'
    case 'corridor':
    case 'route':
      return `${metresText(selector.bufferMetres)} each side of a line`
  }
}

/** A name for a new pack: the route's or area's own, else the place in degrees. */
export function defaultPackName(selector: PackSelector) {
  if (selector.name) return selector.name.slice(0, 100)
  const [w, s, e, n] = selectorShape(selector).bounds
  const lat = (s + n) / 2,
    lng = (w + e) / 2
  return `Area at ${Math.abs(lat).toFixed(2)}°${lat < 0 ? 'S' : 'N'} ${Math.abs(lng).toFixed(2)}°${lng < 0 ? 'W' : 'E'}`
}

/** The DEM a map should read: its own while online, the pack's Terrarium tiles once the page opened offline. */
export interface DemSource {
  tiles: string[]
  encoding: 'terrarium' | 'mapbox'
  tileSize: number
  maxZoom: number
  attribution?: string
}

export function packDem(attribution: string): DemSource {
  return {
    tiles: [TERRARIUM_PACK_URL],
    encoding: 'terrarium',
    tileSize: 256,
    maxZoom: PACK_SOURCES.elevation.maxZoom!,
    attribution,
  }
}

/**
 * A map whose own DEM comes from a host packs may not keep (Mapterhorn) reads the pack's tiles when
 * the page opened with no network. Decided once at load: a source swapped under a running map would
 * blank it (`docs/shared-ui.md`, **Swapping a tile layer without a blank**).
 */
export function demForPage<T extends DemSource>(online: boolean, own: T, offline: DemSource): T | DemSource {
  return online ? own : offline
}

/** How the area is chosen in the download form. */
export type AreaMode = 'view' | 'draw' | 'route'

/** A line a page or the library offers as a corridor. `library` lines keep their item id as a `route` selector. */
export interface PackRoute {
  id: string
  name: string
  line: readonly (readonly [number, number] | readonly [number, number, number])[]
  library?: boolean
}

/**
 * The selector the form's choices describe, or null until they describe an area: the map's view, a
 * drawn outline (three points or more), or a route with a buffer on each side.
 */
export function areaSelector(choice: {
  mode: AreaMode
  view: readonly [number, number, number, number] | null
  drawn: readonly (readonly [number, number])[] | null
  route: PackRoute | null
  bufferMetres: number
}): PackSelector | null {
  if (choice.mode === 'view') {
    if (!choice.view) return null
    const [w, s, e, n] = choice.view
    const bounds: [number, number, number, number] = [
      Math.max(-180, w),
      Math.max(-85.05, s),
      Math.min(180, e),
      Math.min(85.05, n),
    ]
    return bounds[0] < bounds[2] && bounds[1] < bounds[3] ? { kind: 'bounds', bounds } : null
  }
  if (choice.mode === 'draw') {
    const points = choice.drawn ?? []
    if (points.length < 3) return null
    const ring = points.map(([lng, lat]) => [lng, lat])
    const [first] = ring
    const last = ring[ring.length - 1]
    if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]])
    return { kind: 'polygon', polygon: { type: 'Polygon', coordinates: [ring] } }
  }
  const route = choice.route
  const line = (route?.line ?? []).map(([lng, lat]) => [lng, lat] as [number, number])
  if (!route || line.length < 2) return null
  const name = route.name.slice(0, 160) || undefined
  return route.library
    ? { kind: 'route', routeId: route.id.slice(0, 100), line, bufferMetres: choice.bufferMetres, name }
    : { kind: 'corridor', line, bufferMetres: choice.bufferMetres, name }
}
