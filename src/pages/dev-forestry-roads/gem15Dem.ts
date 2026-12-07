/**
 * Google's GEM-15 v1.1 bare-earth terrain (DTM) read straight into the project: a near-global 15 m
 * elevation model from sub-metre optical stereo imagery (2022–2024), with the bare earth estimated by a
 * machine-learning model. Experimental and under review by its producer, so it is screening terrain,
 * never a survey. Published as one cloud-optimized GeoTIFF per 1° × 1° cell, in the cell's WGS84 UTM
 * zone, on Google Cloud Storage, which answers byte ranges with CORS `*` (checked 7 December 2026);
 * NaN is no data (water with a 9 m buffer, snow and ice, salt pans). Heights are on EGM2008.
 *
 * The cells under an area are named from the grid (`gem15Cell`), as the static STAC catalogue names
 * them (`{base}/stac/gem-15/{group}/{cell}/{cell}.json`), and each cell's `dtm` asset is read through
 * `readLocalDemWindow` at its native 15 m cells: nothing resampled, missing cells kept missing.
 *
 * No DOM and no network: the opener is passed in (it resolves `null` where no file is published).
 */
import type { GeoTIFF } from 'geotiff'
import { readLocalDemWindow, type DemTiff, type LocalDemWindow } from './localDemWindow'
import type { Coordinate } from './types'

export const GEM15_BASE = 'https://storage.googleapis.com/climate-and-sustainability/gem-15_v1.1.0'
export const GEM15_STAC = `${GEM15_BASE}/stac/catalog.json`
export const GEM15_PAGE =
  'https://developers.google.com/earth-engine/datasets/catalog/projects_climate-and-sustainability_assets_gem-15_v1_1'
export const GEM15_VIEWER = 'https://climate-and-sustainability.projects.earthengine.app/view/gem-15'
export const GEM15_CREDIT = 'GEM-15 v1.1 · This dataset is produced by Google · CC BY 4.0'
export const GEM15_VERTICAL_REFERENCE = 'EGM2008 (EPSG:3855) · stated by Google for GEM-15 v1.1'
/** The DTM's cell, in metres. */
export const GEM15_CELL_M = 15
/** 1° cells read for one area at most; the road terrain's cell limit at 15 m spans at most four. */
export const GEM15_MAX_CELLS = 4

const signed = (n: number) => (n < 0 ? `m${-n}` : `${n}`)
const group = (n: number) => {
  const g = Math.floor(n / 10) * 10
  return `${g < 0 ? 'm' : 'p'}${Math.abs(g)}`
}

export interface Gem15Cell {
  /** The cell's name in the catalogue, e.g. `wm123s53` for 123° W, 53° N (its west and south edges). */
  id: string
  /** The 10° group folder it sits in, e.g. `p50_m130`. */
  group: string
  west: number
  south: number
  /** The bare-earth DTM's COG. */
  dtmUrl: string
}

/** The 1° cell whose south-west corner is at (`west`, `south`). */
export function gem15Cell(west: number, south: number): Gem15Cell {
  const id = `w${signed(west)}s${signed(south)}`
  const folder = `${group(south)}_${group(west)}`
  return { id, group: folder, west, south, dtmUrl: `${GEM15_BASE}/${folder}/${id}/dtm/zall/mosaic.tif` }
}

/** The cells under `ring` (lon/lat), the one holding its centre first. */
export function gem15CellsFor(ring: readonly Coordinate[]): Gem15Cell[] {
  if (!ring.length) return []
  const lons = ring.map((c) => c[0]),
    lats = ring.map((c) => c[1])
  const west = Math.min(...lons),
    east = Math.max(...lons),
    south = Math.min(...lats),
    north = Math.max(...lats)
  const centre = [Math.floor((west + east) / 2), Math.floor((south + north) / 2)]
  const cells: Gem15Cell[] = []
  for (let lon = Math.floor(west); lon < east || lon === Math.floor(west); lon++)
    for (let lat = Math.floor(south); lat < north || lat === Math.floor(south); lat++) cells.push(gem15Cell(lon, lat))
  const first = (c: Gem15Cell) => (c.west === centre[0] && c.south === centre[1] ? 0 : 1)
  return cells.sort((a, b) => first(a) - first(b))
}

/** The area's coordinates widened by `bufferM`, as a lon/lat box ring (generous by 10%). */
export function bufferedRing(area: { coordinates: readonly Coordinate[]; bufferM: number }): Coordinate[] {
  const lons = area.coordinates.map((c) => c[0]),
    lats = area.coordinates.map((c) => c[1])
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2
  const dLat = (1.1 * Math.max(0, area.bufferM)) / 111_320,
    dLon = dLat / Math.max(0.05, Math.cos((midLat * Math.PI) / 180))
  const west = Math.min(...lons) - dLon,
    east = Math.max(...lons) + dLon,
    south = Math.min(...lats) - dLat,
    north = Math.max(...lats) + dLat
  return [
    [west, north],
    [east, north],
    [east, south],
    [west, south],
  ]
}

/** WGS84 UTM zone EPSG for a point, as GEM-15 projects its cells. */
export const gem15ZoneEpsg = ([lon, lat]: Coordinate) =>
  (lat < 0 ? 32700 : 32600) + Math.max(1, Math.min(60, Math.floor((lon + 180) / 6) + 1))

export interface Gem15Window extends LocalDemWindow {
  /** Cells under the area with no GEM-15 file (water, outside its coverage, or not published). */
  missing: string[]
  /** Cells left out because they are projected in another UTM zone than the area's centre. */
  otherZone: string[]
}

const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('')

/**
 * Reads GEM-15's bare-earth DTM around `area` (lon/lat, widened by `bufferM`) at its native 15 m cells.
 * Cells in another UTM zone than the area's centre are left out and named, because one road terrain has
 * one grid. Throws, with nothing changed, when no cell is published under the area, when the area
 * spans more than `GEM15_MAX_CELLS` cells, or when no cell has an elevation.
 */
export async function readGem15Window(
  area: { coordinates: readonly Coordinate[]; bufferM: number },
  open: (url: string) => Promise<GeoTIFF | null>,
  signal?: AbortSignal,
): Promise<Gem15Window> {
  if (!area.coordinates.length) throw Error('Choose an area.')
  const ring = bufferedRing(area)
  const cells = gem15CellsFor(ring)
  if (cells.length > GEM15_MAX_CELLS)
    throw Error(
      `This area crosses ${cells.length} GEM-15 cells (at most ${GEM15_MAX_CELLS}). Pick one block or road, or a smaller buffer.`,
    )
  const opened = await Promise.all(cells.map(async (cell) => ({ cell, tiff: await open(cell.dtmUrl) })))
  signal?.throwIfAborted()
  const missing = opened.filter((o) => !o.tiff).map((o) => o.cell.id)
  const present = opened.filter((o): o is { cell: Gem15Cell; tiff: GeoTIFF } => !!o.tiff)
  if (!present.length)
    throw Error(
      `GEM-15 publishes no terrain under this area (${missing.join(', ')}): water, snow and ice, or outside its coverage. Your current terrain is unchanged.`,
    )
  const lons = ring.map((c) => c[0]),
    lats = ring.map((c) => c[1])
  const zone = gem15ZoneEpsg([(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2])
  const epsgOf = async (tiff: GeoTIFF) => {
    const keys = (await tiff.getImage()).getGeoKeys() ?? {}
    return Number(keys.ProjectedCSTypeGeoKey)
  }
  const zones = await Promise.all(present.map((p) => epsgOf(p.tiff)))
  const inZone = present.filter((_, i) => zones[i] === zone)
  // Where the centre's zone has no file, read the files of the first zone present.
  const kept = inZone.length ? inZone : present.filter((_, i) => zones[i] === zones[0])
  const otherZone = present.filter((p) => !kept.includes(p)).map((p) => p.cell.id)
  const inputs: DemTiff[] = await Promise.all(
    kept.map(async ({ cell, tiff }) => ({
      name: `GEM-15 v1.1 dtm ${cell.id}`,
      tiff,
      sha256: hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cell.dtmUrl))),
    })),
  )
  const loaded = await readLocalDemWindow(inputs, area, {
    name: 'Google GEM-15 v1.1 · 15 m bare-earth terrain (experimental)',
    verticalReference: GEM15_VERTICAL_REFERENCE,
    sourceLabel: `${GEM15_CREDIT} · DTM from ${GEM15_BASE}`,
    readFrom: 'cloud-optimized GeoTIFFs by byte range',
    sourceIdentity: 'SHA-256 of each file URL',
    signal,
  })
  return { ...loaded, missing, otherZone }
}
