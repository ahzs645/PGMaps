/**
 * A person's own bare-earth GeoTIFF too large to read whole (`docs/forestry-road-design/detail-dem.md`,
 * **Your own large DEM**). The import reads a window of it, the whole file at coarser cells or a piece at
 * the file's own cells, through the same `Blob`-slice reader as Load 1 m DEM (`localDemWindow.ts`), and
 * the terrain records which file it came from (`OwnDemRef`). The browser keeps the file
 * (`ownDemStore.ts`), so when a road runs past the window the next piece is read from it
 * (`ownDemExtension`); the project still embeds only the window, so it opens anywhere.
 *
 * Every box is in the file's own projection and snapped to its cell grid in whole output cells, so a
 * window read later lines up with the one before it cell for cell. Nothing is resampled across cells.
 *
 * No DOM and no network: `crypto.subtle` and `Blob` are passed through from the caller's runtime.
 */
import { MAX_ROAD_RASTER_CELLS } from './terrain'
import type { LocalRaster } from '@/lib/forestry/terrain/localRaster'

/** Bytes the import reads whole; a larger file is read by window. */
export const OWN_DEM_WHOLE_READ_BYTES = 64_000_000
/** Coarsest cell offered, as a multiple of the file's own cell (`LOCAL_DEM_MAX_CELL_FACTOR`). */
export const OWN_DEM_MAX_CELL_FACTOR = 4
/** Bytes hashed from each end of the file for its fingerprint. */
export const OWN_DEM_FINGERPRINT_BYTES = 1_048_576
/** Ground read past a road's section reach when the window follows it, so the next point pegged is still inside. */
export const OWN_DEM_FOLLOW_MARGIN_M = 300

export type Box = readonly [minX: number, minY: number, maxX: number, maxY: number]

/** What the import reads from the file's header, in its own projection. */
export interface OwnDemInfo {
  name: string
  size: number
  epsg: number
  /** Outer corner of pixel (0, 0). */
  corner: readonly [number, number]
  /** Cell size; the second is negative for a north-up file. */
  cell: readonly [number, number]
  width: number
  height: number
}

/** The file a terrain was read from, so more of it can be read (`TerrainMetadata.ownDem`). */
export interface OwnDemRef {
  name: string
  size: number
  lastModified: number
  /** SHA-256 of the size and the first and last `OWN_DEM_FINGERPRINT_BYTES` (`ownDemFingerprint`). */
  fingerprint: string
  epsg: number
  /** The file's own cell, metres. */
  cellM: number
  /** Each output cell is the mean of `cellFactor` × `cellFactor` of the file's cells. */
  cellFactor: number
  /** The file's extent, [minX, minY, maxX, maxY] in its projection. */
  extent: [number, number, number, number]
  /** The terrain checksum as read; only a terrain still as read is read further. */
  readSha256: string
}

export type OwnDemArea = 'whole' | 'centre' | 'view' | 'roads'

export interface OwnDemWindowChoice {
  area: OwnDemArea
  cellFactor: number
}

export interface OwnDemPlan {
  box: Box
  cellM: number
  width: number
  height: number
}

export type OwnDemPlanResult = OwnDemPlan | { refused: string }

export const isRefused = (plan: OwnDemPlanResult): plan is { refused: string } => 'refused' in plan

export const ownDemExtent = (info: Pick<OwnDemInfo, 'corner' | 'cell' | 'width' | 'height'>): Box => {
  const x0 = info.corner[0],
    x1 = info.corner[0] + info.width * info.cell[0],
    y0 = info.corner[1],
    y1 = info.corner[1] + info.height * info.cell[1]
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]
}

/** Whether the import reads this file by window rather than whole. */
export const readsByWindow = (info: Pick<OwnDemInfo, 'size' | 'width' | 'height'>) =>
  info.width * info.height > MAX_ROAD_RASTER_CELLS || info.size > OWN_DEM_WHOLE_READ_BYTES

/** The smallest cell multiple that reads the whole file within the cell limit, or null past `OWN_DEM_MAX_CELL_FACTOR`. */
export function wholeFileFactor(info: Pick<OwnDemInfo, 'width' | 'height'>): number | null {
  for (let f = 1; f <= OWN_DEM_MAX_CELL_FACTOR; f++)
    if (Math.ceil(info.width / f) * Math.ceil(info.height / f) <= MAX_ROAD_RASTER_CELLS) return f
  return null
}

/**
 * The box snapped outward to whole output cells of the file's grid and clipped to the file, with its
 * size in output cells. Snapping from the file's corner is what makes every window line up.
 */
export function snapToGrid(info: Pick<OwnDemInfo, 'corner' | 'cell' | 'width' | 'height'>, box: Box, factor: number) {
  const step = Math.abs(info.cell[0]) * factor,
    stepY = Math.abs(info.cell[1]) * factor
  const [ex0, ey0, ex1, ey1] = ownDemExtent(info)
  // Columns from the west edge, rows from the north edge, in output cells.
  const left = Math.max(0, Math.floor((Math.max(box[0], ex0) - ex0) / step + 1e-9)),
    right = Math.min(Math.ceil(info.width / factor), Math.ceil((Math.min(box[2], ex1) - ex0) / step - 1e-9)),
    top = Math.max(0, Math.floor((ey1 - Math.min(box[3], ey1)) / stepY + 1e-9)),
    bottom = Math.min(Math.ceil(info.height / factor), Math.ceil((ey1 - Math.max(box[1], ey0)) / stepY - 1e-9))
  const width = Math.max(0, right - left),
    height = Math.max(0, bottom - top)
  const snapped: Box = [ex0 + left * step, ey1 - bottom * stepY, ex0 + right * step, ey1 - top * stepY]
  return { box: snapped, width, height }
}

const millions = (cells: number) => `${(cells / 1e6).toFixed(1)} million`
const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.round(m)} m`)

/** A box's size for people, "2.0 × 2.0 km". */
export const boxSize = (box: Box) =>
  `${km(box[2] - box[0])} × ${km(box[3] - box[1])}`.replace(/ km × (.+) km$/, ' × $1 km')

/** A square piece of at most the cell limit around `at`, moved inside the file where it would run off it. */
function pieceAround(info: OwnDemInfo, at: readonly [number, number], factor: number): Box {
  const side = Math.floor(Math.sqrt(MAX_ROAD_RASTER_CELLS)) * Math.abs(info.cell[0]) * factor
  const [ex0, ey0, ex1, ey1] = ownDemExtent(info)
  const place = (centre: number, lo: number, hi: number) => {
    if (hi - lo <= side) return [lo, hi]
    const start = Math.min(Math.max(centre - side / 2, lo), hi - side)
    return [start, start + side]
  }
  const [x0, x1] = place(at[0], ex0, ex1),
    [y0, y1] = place(at[1], ey0, ey1)
  return [x0, y0, x1, y1]
}

/**
 * What a choice reads, or why it cannot. `view` is the map view's centre and `roads` the open
 * project's roads with their reach, both in the file's projection.
 */
export function ownDemPlan(
  info: OwnDemInfo,
  choice: OwnDemWindowChoice,
  where: { view?: readonly [number, number]; roads?: Box } = {},
): OwnDemPlanResult {
  const { cellFactor: f } = choice
  if (!Number.isInteger(f) || f < 1 || f > OWN_DEM_MAX_CELL_FACTOR)
    return { refused: `Choose a cell multiple from 1 to ${OWN_DEM_MAX_CELL_FACTOR}.` }
  const [ex0, ey0, ex1, ey1] = ownDemExtent(info)
  const inside = (p: readonly [number, number]) => p[0] > ex0 && p[0] < ex1 && p[1] > ey0 && p[1] < ey1
  let wanted: Box
  if (choice.area === 'whole') wanted = [ex0, ey0, ex1, ey1]
  else if (choice.area === 'centre') wanted = pieceAround(info, [(ex0 + ex1) / 2, (ey0 + ey1) / 2], f)
  else if (choice.area === 'view') {
    if (!where.view || !inside(where.view)) return { refused: 'The map view is not over this file.' }
    wanted = pieceAround(info, where.view, f)
  } else {
    const roads = where.roads
    if (!roads || roads[2] <= ex0 || roads[0] >= ex1 || roads[3] <= ey0 || roads[1] >= ey1)
      return { refused: 'The roads are not over this file.' }
    wanted = roads
  }
  const snapped = snapToGrid(info, wanted, f)
  if (snapped.width < 2 || snapped.height < 2) return { refused: 'Too little of the file is in this area.' }
  const cells = snapped.width * snapped.height
  if (cells > MAX_ROAD_RASTER_CELLS)
    return {
      refused: `${boxSize(snapped.box)} at ${Math.abs(info.cell[0]) * f} m needs ${millions(cells)} cells; the limit is ${millions(MAX_ROAD_RASTER_CELLS)}.`,
    }
  return { box: snapped.box, cellM: Math.abs(info.cell[0]) * f, width: snapped.width, height: snapped.height }
}

/**
 * The choice the import starts on: the whole file at the finest cells that fit, else a piece at the
 * file's own cells under the roads, the map view or the file's centre, the first that applies.
 */
export function defaultOwnDemChoice(
  info: OwnDemInfo,
  where: { view?: readonly [number, number]; roads?: Box } = {},
): OwnDemWindowChoice {
  for (const area of ['roads', 'view'] as const)
    if (!isRefused(ownDemPlan(info, { area, cellFactor: 1 }, where))) return { area, cellFactor: 1 }
  const whole = wholeFileFactor(info)
  return whole !== null && whole <= 2 ? { area: 'whole', cellFactor: whole } : { area: 'centre', cellFactor: 1 }
}

/** The box a raster's cells cover, from its cell-centre origin. */
export function rasterBox(raster: Pick<LocalRaster, 'origin' | 'pixelSize' | 'width' | 'height'>): Box {
  const [sx, sy] = raster.pixelSize
  const x0 = raster.origin[0] - sx / 2,
    y0 = raster.origin[1] - sy / 2,
    x1 = x0 + raster.width * sx,
    y1 = y0 + raster.height * sy
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]
}

const union = (a: Box, b: Box): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
]

/** The box round road points (already in the file's projection), widened by `marginM`. */
export function roadsBox(points: ReadonlyArray<readonly [number, number]>, marginM: number): Box | null {
  if (!points.length) return null
  return [
    Math.min(...points.map((p) => p[0])) - marginM,
    Math.min(...points.map((p) => p[1])) - marginM,
    Math.max(...points.map((p) => p[0])) + marginM,
    Math.max(...points.map((p) => p[1])) + marginM,
  ]
}

const sameBox = (a: Box, b: Box, tolerance: number) => a.every((v, i) => Math.abs(v - b[i]) <= tolerance)

/** Ground a road needs read round it: its section reach and this much more, so its edge never reads as past. */
export const OWN_DEM_REACH_SLACK_M = 20

/**
 * The next window to read when roads run past the one read. `roads` is the box round the roads' points;
 * the ground within `reachM` of them (their sections) is required, the ground within `marginM` wanted.
 * Read: the window and the roads with their margin together; past the cell limit, the required ground
 * with as much more, towards that, as the limit allows (`roadsOnly`); refused, with the roads' size,
 * when the required ground alone passes it. Refused too when the file holds nothing more there.
 */
export function ownDemExtension(
  ref: Pick<OwnDemRef, 'extent' | 'cellM' | 'cellFactor' | 'name'>,
  raster: Pick<LocalRaster, 'origin' | 'pixelSize' | 'width' | 'height'>,
  roads: { box: Box; reachM: number; marginM: number },
): OwnDemPlanResult & { roadsOnly?: boolean } {
  const [x0, y0, x1, y1] = ref.extent
  const grid = {
    corner: [x0, y1] as const,
    cell: [ref.cellM, -ref.cellM] as const,
    width: Math.round((x1 - x0) / ref.cellM),
    height: Math.round((y1 - y0) / ref.cellM),
  }
  const grow = (box: Box, m: number): Box => [box[0] - m, box[1] - m, box[2] + m, box[3] + m]
  const current = rasterBox(raster),
    cellM = ref.cellM * ref.cellFactor
  const required = grow(roads.box, roads.reachM),
    wanted = union(current, grow(roads.box, Math.max(roads.marginM, roads.reachM)))
  const whole = snapToGrid(grid, wanted, ref.cellFactor)
  if (sameBox(whole.box, snapToGrid(grid, current, ref.cellFactor).box, cellM / 2))
    return { refused: `${ref.name} has no ground past what was already read under these roads.` }
  const fits = (s: ReturnType<typeof snapToGrid>) =>
    s.width >= 2 && s.height >= 2 && s.width * s.height <= MAX_ROAD_RASTER_CELLS
  if (fits(whole)) return { box: whole.box, cellM, width: whole.width, height: whole.height, roadsOnly: false }
  const tight = snapToGrid(grid, required, ref.cellFactor)
  if (!fits(tight))
    return {
      refused: `The roads and their sections span ${boxSize(tight.box)}, ${millions(tight.width * tight.height)} cells at ${cellM} m; the limit is ${millions(MAX_ROAD_RASTER_CELLS)}. Import the file again at coarser cells, or split the roads into projects.`,
    }
  // The required ground grown evenly on every side, inside what was wanted, as far as the limit
  // allows: halving finds the margin to a cell.
  const grown = (m: number) =>
    snapToGrid(
      grid,
      [
        Math.max(wanted[0], required[0] - m),
        Math.max(wanted[1], required[1] - m),
        Math.min(wanted[2], required[2] + m),
        Math.min(wanted[3], required[3] + m),
      ],
      ref.cellFactor,
    )
  let lo = 0,
    hi = Math.max(wanted[2] - wanted[0], wanted[3] - wanted[1])
  while (hi - lo > cellM) {
    const mid = (lo + hi) / 2
    if (fits(grown(mid))) lo = mid
    else hi = mid
  }
  const best = grown(lo)
  return { box: best.box, cellM, width: best.width, height: best.height, roadsOnly: true }
}

const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('')

/**
 * The file's fingerprint: SHA-256 of its size and its first and last `OWN_DEM_FINGERPRINT_BYTES`. A
 * GeoTIFF's header, tile offsets and byte counts sit in those ends, so another file of the same size
 * almost never matches; hashing all of a 1 GB file would hold it in memory. The record says so.
 */
export async function ownDemFingerprint(file: Blob): Promise<string> {
  const head = await file.slice(0, OWN_DEM_FINGERPRINT_BYTES).arrayBuffer()
  const tail =
    file.size > OWN_DEM_FINGERPRINT_BYTES
      ? await file.slice(Math.max(OWN_DEM_FINGERPRINT_BYTES, file.size - OWN_DEM_FINGERPRINT_BYTES)).arrayBuffer()
      : new ArrayBuffer(0)
  const size = new TextEncoder().encode(`${file.size}|`)
  const joined = new Uint8Array(size.length + head.byteLength + tail.byteLength)
  joined.set(size)
  joined.set(new Uint8Array(head), size.length)
  joined.set(new Uint8Array(tail), size.length + head.byteLength)
  return hex(await crypto.subtle.digest('SHA-256', joined))
}

export const OWN_DEM_FINGERPRINT_RULE =
  'SHA-256 of the file size and its first and last 1 MiB (the header and tile index); the whole file is not hashed'

/** Reads a stored reference, refusing anything it cannot check. */
export function parseOwnDemRef(raw: unknown): OwnDemRef {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Own DEM record must be an object.')
  const r = raw as Record<string, unknown>
  const text = (v: unknown, label: string, max: number) => {
    if (typeof v !== 'string' || !v || v.length > max)
      throw Error(`${label} must be text of at most ${max} characters.`)
    return v
  }
  const num = (v: unknown, label: string, min: number, max: number) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw Error(`${label} is out of range.`)
    return v
  }
  const hash = (v: unknown, label: string) => {
    const h = text(v, label, 64)
    if (!/^[a-f0-9]{64}$/.test(h)) throw Error(`${label} must be a SHA-256 digest.`)
    return h
  }
  const extent = r.extent
  if (
    !Array.isArray(extent) ||
    extent.length !== 4 ||
    !extent.every((v) => typeof v === 'number' && Number.isFinite(v)) ||
    extent[0] >= extent[2] ||
    extent[1] >= extent[3]
  )
    throw Error('Own DEM extent must be [minX, minY, maxX, maxY].')
  const epsg = num(r.epsg, 'Own DEM EPSG code', 1, 100000)
  const cellFactor = num(r.cellFactor, 'Own DEM cell multiple', 1, OWN_DEM_MAX_CELL_FACTOR)
  if (!Number.isInteger(epsg) || !Number.isInteger(cellFactor)) throw Error('Own DEM EPSG and cell multiple are whole.')
  return {
    name: text(r.name, 'Own DEM file name', 200),
    size: num(r.size, 'Own DEM file size', 1, 1e13),
    lastModified: num(r.lastModified, 'Own DEM modified time', 0, 1e15),
    fingerprint: hash(r.fingerprint, 'Own DEM fingerprint'),
    epsg,
    cellM: num(r.cellM, 'Own DEM cell', 0.01, 5000),
    cellFactor,
    extent: [extent[0], extent[1], extent[2], extent[3]],
    readSha256: hash(r.readSha256, 'Own DEM terrain checksum'),
  }
}
