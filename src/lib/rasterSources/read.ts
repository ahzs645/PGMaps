/**
 * Any source's cells over an area, as `RasterWindow`s on its own grid: one reader per access kind,
 * all ending in the same window. A COG is read from the coarsest image no coarser than the cell
 * asked for (`targetCellM`) and within `maxCells`; tiles of one grid are joined into one window;
 * files in different CRSs stay separate windows. DOM and network free: fetching, opening a GeoTIFF
 * and decoding LERC are passed in (`ReadDeps`), so tests stand in for each.
 */
import {
  ethCellDeg,
  ethCellSizeM,
  ethWindowSize,
  readEthWindow,
  ETH_MAX_LEVEL,
  type EthTile,
} from '@/lib/forestry/canopy/ethTiles'
import { mercatorPixel, readMetaChm, type ChmTiff } from '@/lib/forestry/canopy/metaChm'
import { tilesFor } from './tileNames'
import type { RasterSource } from './types'
import { boundsInCrs, windowCorners, type LonLatBounds, type RasterWindow } from './window'

/** The parts of a geotiff.js image a read needs. */
export interface TiffImage {
  getWidth(): number
  getHeight(): number
  getOrigin(): number[]
  getResolution(): number[]
  getGeoKeys(): Record<string, number | undefined> | null
  getGDALNoData(): number | null
  getSamplesPerPixel(): number
  fileDirectory: { NewSubfileType?: number; ModelTransformation?: unknown }
  readRasters(options: {
    window: [number, number, number, number]
    samples: number[]
    interleave: true
    signal?: AbortSignal
  }): Promise<ArrayLike<number>>
}
export interface TiffFile {
  getImageCount(): Promise<number>
  getImage(index: number): Promise<TiffImage>
}

export interface ReadDeps {
  fetch: typeof fetch
  /** Opens a GeoTIFF by URL, reading byte ranges; null where there is no file (a 404). */
  openUrl(url: string, signal?: AbortSignal): Promise<TiffFile | null>
  /** Opens a picked file. */
  openFile(file: Blob & { name: string }): Promise<TiffFile>
  /** Decodes an ArcGIS LERC tile. */
  decodeLerc(bytes: ArrayBuffer): Promise<EthTile>
  signal?: AbortSignal
}

export interface ReadOptions {
  /** The most cells read for the whole area; a coarser overview is read to keep within it. */
  maxCells: number
  /** The cell wanted on the ground, metres: the coarsest image no coarser than it is read. */
  targetCellM?: number
  year?: number
  /** For `files` sources. */
  files?: readonly (Blob & { name: string })[]
}

export class RasterTooLarge extends Error {
  constructor(what: string) {
    super(`${what} is too large to read here, even from its coarsest overview: choose a smaller area or zoom in.`)
    this.name = 'RasterTooLarge'
  }
}

const aborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException('The read was cancelled.', 'AbortError')
}

/** A cell's ground size, metres, for a CRS and a cell in it, at a latitude. */
export function groundCellM(epsg: number, cell: number, lat: number) {
  if (epsg === 4326) return cell * 111_320 * Math.cos((lat * Math.PI) / 180)
  if (epsg === 3857) return cell * Math.cos((lat * Math.PI) / 180)
  return cell
}

/** A file's CRS, corner, cell and images, read from its first image. */
async function describeTiff(tiff: TiffFile, name: string) {
  const image = await tiff.getImage(0)
  if (image.getSamplesPerPixel() < 1) throw Error(`${name} holds no cells.`)
  if (image.fileDirectory.ModelTransformation)
    throw Error(`${name}: reproject a rotated raster to a north-up grid first.`)
  const keys = image.getGeoKeys() ?? {}
  const epsg = Number(keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey)
  if (!Number.isInteger(epsg) || epsg === 32767) throw Error(`${name}: save it with an EPSG code.`)
  if (keys.ProjLinearUnitsGeoKey && keys.ProjLinearUnitsGeoKey !== 9001)
    throw Error(`${name}: its coordinates are not in metres.`)
  const [sx, sy] = image.getResolution()
  const origin = image.getOrigin()
  if (keys.GTRasterTypeGeoKey === 2) {
    origin[0] -= sx / 2
    origin[1] -= sy / 2
  }
  const width = image.getWidth()
  const images: { image: TiffImage; factor: number }[] = [{ image, factor: 1 }]
  const count = await tiff.getImageCount()
  for (let i = 1; i < count; i++) {
    const overview = await tiff.getImage(i)
    if ((overview.fileDirectory.NewSubfileType ?? 0) & 4) continue
    const factor = width / overview.getWidth()
    if (factor > 1) images.push({ image: overview, factor })
  }
  images.sort((a, b) => a.factor - b.factor)
  return {
    epsg,
    corner: [origin[0], origin[1]] as [number, number],
    cell: [sx, sy] as [number, number],
    width,
    height: image.getHeight(),
    nodata: image.getGDALNoData(),
    images,
  }
}

type Described = Awaited<ReturnType<typeof describeTiff>>

/** The full-resolution cells a box covers in a file: columns and rows, or null outside it. */
function fileWindow(file: Described, bounds: LonLatBounds) {
  const [x0, y0, x1, y1] = boundsInCrs(bounds, file.epsg)
  const [cx, cy] = file.corner,
    [sx, sy] = file.cell
  // sy is negative for a north-up file: the box's north edge is its first row.
  // A box edge within rounding of a cell edge takes that edge, not the next cell.
  const down = (v: number) => Math.floor(v + 1e-7),
    up = (v: number) => Math.ceil(v - 1e-7)
  const c0 = Math.max(0, down((x0 - cx) / sx))
  const c1 = Math.min(file.width, up((x1 - cx) / sx))
  const r0 = Math.max(0, down((sy < 0 ? y1 - cy : y0 - cy) / sy))
  const r1 = Math.min(file.height, up((sy < 0 ? y0 - cy : y1 - cy) / sy))
  return c1 > c0 && r1 > r0 ? { c0, c1, r0, r1 } : null
}

/** The image to read a window from: the coarsest no coarser than the target, within the budget. */
function pickImage(file: Described, cells: number, maxCells: number, targetCellM: number | undefined, lat: number) {
  const fits = file.images.filter((i) => cells / (i.factor * i.factor) <= maxCells)
  if (!fits.length) return null
  if (targetCellM === undefined) return fits[0]
  const fine = fits.filter((i) => groundCellM(file.epsg, Math.abs(file.cell[0]) * i.factor, lat) <= targetCellM)
  return fine.length ? fine[fine.length - 1] : fits[0]
}

const asTyped = (values: ArrayLike<number>): RasterWindow['data'] =>
  values instanceof Uint8Array || values instanceof Uint16Array || values instanceof Float32Array
    ? values
    : Float32Array.from(values)

/** One file's cells over a box, or null where the box misses it. */
async function readTiffWindow(
  tiff: TiffFile,
  name: string,
  bounds: LonLatBounds,
  { maxCells, targetCellM }: Pick<ReadOptions, 'maxCells' | 'targetCellM'>,
  signal?: AbortSignal,
): Promise<RasterWindow | null> {
  const file = await describeTiff(tiff, name)
  const box = fileWindow(file, bounds)
  if (!box) return null
  const lat = (bounds[1] + bounds[3]) / 2
  const picked = pickImage(file, (box.c1 - box.c0) * (box.r1 - box.r0), maxCells, targetCellM, lat)
  if (!picked) throw new RasterTooLarge(name)
  const f = picked.factor
  const c0 = Math.floor(box.c0 / f),
    r0 = Math.floor(box.r0 / f)
  const c1 = Math.min(picked.image.getWidth(), Math.ceil(box.c1 / f)),
    r1 = Math.min(picked.image.getHeight(), Math.ceil(box.r1 / f))
  aborted(signal)
  const values = await picked.image.readRasters({ window: [c0, r0, c1, r1], samples: [0], interleave: true, signal })
  return {
    epsg: file.epsg,
    corner: [file.corner[0] + c0 * file.cell[0] * f, file.corner[1] + r0 * file.cell[1] * f],
    cell: [file.cell[0] * f, file.cell[1] * f],
    width: c1 - c0,
    height: r1 - r0,
    data: asTyped(values),
    nodata: file.nodata,
    overview: Math.round(Math.log2(f)),
    sources: [name],
  }
}

/**
 * Windows of one grid joined into one (the tiles of a degree-tiled source); windows on other grids
 * are kept apart. Cells no window covers are `fill`.
 */
/** Whether a cell offset is a whole number of cells, within rounding. */
const whole = (cells: number) => Math.abs(cells - Math.round(cells)) < 1e-6

export function joinWindows(windows: readonly RasterWindow[], fill = 0): RasterWindow[] {
  const groups: RasterWindow[][] = []
  for (const w of windows) {
    const group = groups.find(
      ([g]) =>
        g.epsg === w.epsg &&
        Math.abs(g.cell[0] - w.cell[0]) < 1e-12 &&
        Math.abs(g.cell[1] - w.cell[1]) < 1e-12 &&
        whole((w.corner[0] - g.corner[0]) / g.cell[0]) &&
        whole((w.corner[1] - g.corner[1]) / g.cell[1]) &&
        g.data.constructor === w.data.constructor,
    )
    if (group) group.push(w)
    else groups.push([w])
  }
  return groups.map((group) => {
    if (group.length === 1) return group[0]
    const [first] = group
    const [sx, sy] = first.cell
    const col = (w: RasterWindow) => Math.round((w.corner[0] - first.corner[0]) / sx)
    const row = (w: RasterWindow) => Math.round((w.corner[1] - first.corner[1]) / sy)
    const c0 = Math.min(...group.map(col)),
      r0 = Math.min(...group.map(row))
    const width = Math.max(...group.map((w) => col(w) + w.width)) - c0
    const height = Math.max(...group.map((w) => row(w) + w.height)) - r0
    const Data = first.data.constructor as new (length: number) => RasterWindow['data']
    const data = new Data(width * height)
    if (fill) data.fill(fill)
    for (const w of group) {
      const dc = col(w) - c0,
        dr = row(w) - r0
      for (let r = 0; r < w.height; r++)
        data.set(w.data.subarray(r * w.width, (r + 1) * w.width), (dr + r) * width + dc)
    }
    return {
      ...first,
      corner: [first.corner[0] + c0 * sx, first.corner[1] + r0 * sy] as [number, number],
      width,
      height,
      data,
      overview: Math.max(...group.map((w) => w.overview)),
      sources: group.flatMap((w) => w.sources),
    }
  })
}

/** Planetary Computer read tokens by collection, kept until shortly before they expire. */
const tokens = new Map<string, { token: string; until: number }>()

async function planetaryToken(collection: string, deps: ReadDeps) {
  const kept = tokens.get(collection)
  if (kept && kept.until > Date.now()) return kept.token
  const response = await deps.fetch(`https://planetarycomputer.microsoft.com/api/sas/v1/token/${collection}`, {
    signal: deps.signal,
  })
  if (!response.ok) throw Error(`Planetary Computer refused a read token (${response.status}).`)
  const body = (await response.json()) as { token: string; 'msft:expiry'?: string }
  const expiry = body['msft:expiry'] ? Date.parse(body['msft:expiry']) : Date.now() + 30 * 60_000
  tokens.set(collection, { token: body.token, until: expiry - 5 * 60_000 })
  return body.token
}

/** The STAC items over a box: each one's asset URL, signed where the host asks. */
async function stacAssets(
  access: Extract<RasterSource['access'], { kind: 'stac' }>,
  bounds: LonLatBounds,
  year: number | undefined,
  deps: ReadDeps,
) {
  const response = await deps.fetch(`${access.api.replace(/\/$/, '')}/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      collections: [access.collection],
      bbox: bounds,
      limit: 50,
      ...(year ? { datetime: `${year}-01-01T00:00:00Z/${year}-12-31T23:59:59Z` } : {}),
    }),
    signal: deps.signal,
  })
  if (!response.ok) throw Error(`The STAC search answered ${response.status}.`)
  const found = (await response.json()) as {
    features: {
      id: string
      properties?: { datetime?: string | null; start_datetime?: string }
      assets: Record<string, { href: string }>
    }[]
  }
  // One item per footprint: the latest where a year was not asked for.
  const items = found.features.filter((f) => f.assets[access.asset])
  const token =
    access.sign === 'planetary-computer' && items.length ? await planetaryToken(access.collection, deps) : null
  return items.map((f) => {
    const href = f.assets[access.asset].href
    return { id: f.id, url: token ? `${href}${href.includes('?') ? '&' : '?'}${token}` : href }
  })
}

/** Every window a source holds over a box (most read as one). */
export async function readSourceWindows(
  source: RasterSource,
  bounds: LonLatBounds,
  options: ReadOptions,
  deps: ReadDeps,
): Promise<RasterWindow[]> {
  const access = source.access
  const year = options.year ?? source.years?.at(-1)
  const lat = (bounds[1] + bounds[3]) / 2
  const fromUrls = async (urls: { url: string; name: string }[]) => {
    const share = Math.max(1, Math.floor(options.maxCells / Math.max(1, urls.length)))
    const windows: RasterWindow[] = []
    for (const { url, name } of urls) {
      aborted(deps.signal)
      const tiff = await deps.openUrl(url, deps.signal)
      if (!tiff) continue
      const window = await readTiffWindow(tiff, name, bounds, { ...options, maxCells: share }, deps.signal)
      if (window) windows.push(window)
    }
    return joinWindows(windows)
  }
  switch (access.kind) {
    case 'cog':
      return fromUrls([{ url: access.url, name: access.url.split('/').pop()!.split('?')[0] }])
    case 'cog-tiles':
      return fromUrls(
        tilesFor(bounds, access, year).map((t) => ({ url: t.url, name: t.url.split('/').pop()!.split('?')[0] })),
      )
    case 'stac': {
      const assets = await stacAssets(access, bounds, year, deps)
      if (!assets.length) return []
      return fromUrls(assets.map((a) => ({ url: a.url, name: a.id })))
    }
    case 'files': {
      const windows: RasterWindow[] = []
      const files = options.files ?? []
      const share = Math.max(1, Math.floor(options.maxCells / Math.max(1, files.length)))
      for (const file of files) {
        aborted(deps.signal)
        const window = await readTiffWindow(
          await deps.openFile(file),
          file.name,
          bounds,
          { ...options, maxCells: share },
          deps.signal,
        )
        if (window) windows.push(window)
      }
      return joinWindows(windows)
    }
    case 'quadkey-cog': {
      const base = access.template.replace(/\/chm\/\{quadkey\}\.tif$/, '')
      const world = 40_075_016.685_578_49
      for (let overview = 0; overview <= 6; overview++) {
        const zoom = 25 - overview
        const [fx0, fy0] = mercatorPixel(bounds[0], bounds[3], zoom)
        const [fx1, fy1] = mercatorPixel(bounds[2], bounds[1], zoom)
        const cells = (Math.ceil(fx1) - Math.floor(fx0)) * (Math.ceil(fy1) - Math.floor(fy0))
        if (cells > options.maxCells) continue
        // The coarsest overview no coarser than the cell asked for: go on while the next still is.
        const coarserM = groundCellM(3857, world / 2 ** (zoom - 1), lat)
        if (options.targetCellM !== undefined && overview < 6 && coarserM <= options.targetCellM) continue
        const grid = await readMetaChm(
          bounds,
          async (url) => {
            const tiff = await deps.openUrl(url, deps.signal)
            if (!tiff) throw Error(`No file at ${url.split('/').pop()}.`)
            return tiff as unknown as ChmTiff
          },
          { overview, base, maxPixels: options.maxCells },
        )
        const size = world / 2 ** grid.zoom
        const half = world / 2
        return [
          {
            epsg: 3857,
            corner: [grid.x0 * size - half, half - grid.y0 * size],
            cell: [size, -size],
            width: grid.width,
            height: grid.height,
            data: grid.data,
            nodata: null,
            overview,
            sources: grid.sources.map((s) => s.split('/').pop()!),
          },
        ]
      }
      throw new RasterTooLarge(source.label)
    }
    case 'esri-tiled-image': {
      let level = ETH_MAX_LEVEL
      for (; level >= 0; level--) {
        const size = ethWindowSize(bounds, level)
        const coarser = ethCellSizeM(level - 1, lat)[1]
        if (size.width * size.height > options.maxCells) continue
        if (options.targetCellM !== undefined && level > 0 && coarser <= options.targetCellM) continue
        break
      }
      if (level < 0) throw new RasterTooLarge(source.label)
      const base = access.url.replace(/\/$/, '')
      const window = await readEthWindow(bounds, level, async (l, row, col) => {
        aborted(deps.signal)
        const response = await deps.fetch(`${base}/tile/${l}/${row}/${col}`, { signal: deps.signal })
        if (response.status === 404) return null
        if (!response.ok) throw Error(`${source.label} answered ${response.status} for a tile.`)
        const bytes = await response.arrayBuffer()
        return bytes.byteLength ? deps.decodeLerc(bytes) : null
      })
      const cellDeg = ethCellDeg(level)
      return [
        {
          epsg: 4326,
          corner: [-180 + window.col0 * cellDeg, 84 - window.row0 * cellDeg],
          cell: [cellDeg, -cellDeg],
          width: window.width,
          height: window.height,
          data: window.data,
          nodata: null,
          overview: ETH_MAX_LEVEL - level,
          sources: [`${source.label}, level ${level}`],
        },
      ]
    }
    case 'none':
      throw Error(source.unavailable ?? `${source.label} cannot be read here.`)
  }
}

/** The lon/lat box a link or files cover, for fitting a map to what was just added; null for others. */
export async function sourceLonLatBounds(
  source: RasterSource,
  deps: ReadDeps,
  files: readonly (Blob & { name: string })[] = [],
): Promise<LonLatBounds | null> {
  const tiffs: { tiff: TiffFile; name: string }[] = []
  if (source.access.kind === 'cog') {
    const tiff = await deps.openUrl(source.access.url, deps.signal)
    if (tiff) tiffs.push({ tiff, name: source.label })
  } else if (source.access.kind === 'files')
    for (const file of files) tiffs.push({ tiff: await deps.openFile(file), name: file.name })
  if (!tiffs.length) return null
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { tiff, name } of tiffs) {
    const file = await describeTiff(tiff, name)
    for (const [lon, lat] of windowCorners({ ...file, cell: file.cell })) {
      w = Math.min(w, lon)
      e = Math.max(e, lon)
      s = Math.min(s, lat)
      n = Math.max(n, lat)
    }
  }
  return [w, s, e, n]
}

/** Cells read at most to find a file's range of values: its coarsest overview must fit. */
export const VALUE_RANGE_MAX_CELLS = 4_000_000
/** The share of cells left out at each end of a value range, so a few spikes do not stretch it. */
export const VALUE_RANGE_TAIL = 0.01

/**
 * The range a source's values mostly fall in (its 1st to 99th percentile), read from the coarsest
 * overview of a link or of the first picked file, or null where none is small enough to read whole
 * or it holds no values. The overview's cells are averages, so a lone pit or peak finer than it can
 * fall outside the range.
 */
export async function sourceValueRange(
  source: RasterSource,
  deps: ReadDeps,
  files: readonly (Blob & { name: string })[] = [],
): Promise<[number, number] | null> {
  let tiff: TiffFile | null = null
  let name = source.label
  if (source.access.kind === 'cog') tiff = await deps.openUrl(source.access.url, deps.signal)
  else if (source.access.kind === 'files' && files[0]) {
    tiff = await deps.openFile(files[0])
    name = files[0].name
  }
  if (!tiff) return null
  const file = await describeTiff(tiff, name)
  const coarsest = file.images[file.images.length - 1].image
  const [width, height] = [coarsest.getWidth(), coarsest.getHeight()]
  if (width * height > VALUE_RANGE_MAX_CELLS) return null
  aborted(deps.signal)
  const cells = await coarsest.readRasters({
    window: [0, 0, width, height],
    samples: [0],
    interleave: true,
    signal: deps.signal,
  })
  const values: number[] = []
  for (let i = 0; i < cells.length; i++) {
    const v = cells[i]
    if (Number.isFinite(v) && v !== file.nodata) values.push(v)
  }
  if (!values.length) return null
  values.sort((a, b) => a - b)
  const at = (share: number) => values[Math.min(values.length - 1, Math.floor(share * values.length))]
  return [at(VALUE_RANGE_TAIL), at(1 - VALUE_RANGE_TAIL)]
}
