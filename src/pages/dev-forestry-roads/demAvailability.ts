/**
 * Whether NRCan's 1 m LiDAR and Google's GEM-15 hold terrain under an area, checked before anything is
 * loaded, so the Load DEM dialog can say which source covers it (`demSources.ts` ranks the answers).
 * Both are screens of a fixed sample of `DEM_CHECK_SAMPLES` × `DEM_CHECK_SAMPLES` points over the
 * area's box; loading reports the share actually read.
 *
 * - NRCan: its national 1 m mosaic answers every search with one 500 km tile whose index alone is about
 *   11 MB, so the check reads instead the outline each LiDAR project publishes (`hrdem-lidar`, one
 *   `extent` GeoJSON of about 100 KB each, generalized) and counts the sample points inside them.
 * - GEM-15: each 1° cell's COG has overviews to 240 m, so the check opens the cells and reads one
 *   overview window of about `DEM_CHECK_SAMPLES` cells across, counting the points with an elevation.
 *
 * LidarBC (its tile index and evidence) and CDED (`cdedAvailability`) are checked elsewhere.
 *
 * No DOM and no network: `fetch` and the GeoTIFF opener are passed in.
 */
import type { GeoTIFF, GeoTIFFImage } from 'geotiff'
import { DEM_MIN_SHARE, type DemAvailability } from './demSources'
import { GEM15_MAX_CELLS, gem15CellsFor } from './gem15Dem'
import { HRDEM_SEARCH_URL } from './hrdem'
import { roadProjection } from './terrain'
import type { Coordinate } from './types'

/** NRCan's collection of 1 m HRDEM by LiDAR project, each with its coverage outline. */
export const HRDEM_PROJECT_COLLECTION = 'hrdem-lidar'
const HRDEM_EXTENT_PREFIX = 'https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-lidar/'
/** Projects read for one check at most; more means a search too wide to screen. */
export const DEM_CHECK_MAX_PROJECTS = 12
/** Sample points per side of the area's box. */
export const DEM_CHECK_SAMPLES = 32
/** Overview pixels read per file at most (a 512 × 512 window). */
export const DEM_CHECK_MAX_PIXELS = 512 * 512

/** Cell centres of an n × n grid over `ring`'s lon/lat box. */
export function samplePoints(ring: readonly Coordinate[], n = DEM_CHECK_SAMPLES): Coordinate[] {
  const lons = ring.map((c) => c[0]),
    lats = ring.map((c) => c[1])
  const west = Math.min(...lons),
    east = Math.max(...lons),
    south = Math.min(...lats),
    north = Math.max(...lats)
  const points: Coordinate[] = []
  for (let row = 0; row < n; row++)
    for (let col = 0; col < n; col++)
      points.push([west + ((col + 0.5) * (east - west)) / n, north - ((row + 0.5) * (north - south)) / n])
  return points
}

type Polygon = number[][][]

/** Even-odd test of a point against one polygon's rings (holes included). */
function inPolygon([x, y]: Coordinate, polygon: Polygon): boolean {
  let inside = false
  for (const ring of polygon)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i],
        [xj, yj] = ring[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
    }
  return inside
}

/** Share of `points` inside any of `polygons`. */
export function shareInside(points: readonly Coordinate[], polygons: readonly Polygon[]): number {
  if (!points.length) return 0
  const boxes = polygons.map((p) => {
    const xs = p[0].map((c) => c[0]),
      ys = p[0].map((c) => c[1])
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  })
  let inside = 0
  for (const point of points)
    if (
      polygons.some(
        (polygon, i) =>
          point[0] >= boxes[i][0] &&
          point[0] <= boxes[i][2] &&
          point[1] >= boxes[i][1] &&
          point[1] <= boxes[i][3] &&
          inPolygon(point, polygon),
      )
    )
      inside++
  return inside / points.length
}

function polygonsOf(geometry: unknown): Polygon[] {
  const g = geometry as { type?: string; coordinates?: unknown } | null
  if (g?.type === 'Polygon' && Array.isArray(g.coordinates)) return [g.coordinates as Polygon]
  if (g?.type === 'MultiPolygon' && Array.isArray(g.coordinates)) return g.coordinates as Polygon[]
  return []
}

/** Project outlines read this session, by URL: they change only when NRCan republishes a project. */
const extents = new Map<string, Promise<Polygon[]>>()

function readExtent(url: string, fetcher: typeof fetch, signal?: AbortSignal): Promise<Polygon[]> {
  let read = extents.get(url)
  if (!read) {
    read = fetcher(url, { signal, credentials: 'omit' }).then(async (response) => {
      if (!response.ok) throw Error(`HTTP ${response.status}`)
      const body = (await response.json()) as { type?: string; geometry?: unknown; features?: { geometry?: unknown }[] }
      return body.type === 'FeatureCollection'
        ? (body.features ?? []).flatMap((f) => polygonsOf(f.geometry))
        : polygonsOf(body.type === 'Feature' ? body.geometry : body)
    })
    extents.set(url, read)
    // A failed or cancelled read is asked again next time.
    read.catch(() => extents.delete(url))
  }
  return read
}

/** How much of `ring` (lon/lat) NRCan's 1 m LiDAR projects reach, by their published outlines. */
export async function checkHrdemCoverage(
  ring: readonly Coordinate[],
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<DemAvailability> {
  const lons = ring.map((c) => c[0]),
    lats = ring.map((c) => c[1])
  const url = new URL(HRDEM_SEARCH_URL)
  url.search = new URLSearchParams({
    collections: HRDEM_PROJECT_COLLECTION,
    bbox: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)].join(','),
    limit: String(DEM_CHECK_MAX_PROJECTS + 1),
  }).toString()
  const response = await fetcher(url, { signal, credentials: 'omit' })
  if (!response.ok) return { state: 'failed', reason: `NRCan's catalogue answered HTTP ${response.status}.` }
  const body = (await response.json()) as {
    features?: { id?: string; assets?: Record<string, { href?: string }> }[]
    links?: { rel?: string }[]
  }
  const items = body.features ?? []
  if (!items.length) return { state: 'none', reason: 'NRCan lists no 1 m LiDAR project here.' }
  if (items.length > DEM_CHECK_MAX_PROJECTS || body.links?.some((l) => l.rel === 'next'))
    return { state: 'unchecked', reason: 'Too many NRCan LiDAR projects cross this area to check them all.' }
  const hrefs = items.map((item) => item.assets?.extent?.href)
  if (hrefs.some((href) => !href?.startsWith(HRDEM_EXTENT_PREFIX)))
    return { state: 'unchecked', reason: 'An NRCan LiDAR project here publishes no outline to check against.' }
  const polygons = (await Promise.all(hrefs.map((href) => readExtent(href!, fetcher, signal)))).flat()
  signal?.throwIfAborted()
  const share = shareInside(samplePoints(ring), polygons)
  return share < DEM_MIN_SHARE
    ? {
        state: 'none',
        reason: `NRCan's LiDAR outlines near here (${items.length === 1 ? 'one project' : `${items.length} projects`}) do not reach this area.`,
      }
    : { state: 'measured', share, how: "NRCan's LiDAR project outlines, generalized" }
}

/**
 * Share of `points` (lon/lat) with an elevation in any of `tiffs`, read from one overview window of
 * each, about `DEM_CHECK_SAMPLES` overview cells across the points.
 */
export async function sampledShare(
  points: readonly Coordinate[],
  tiffs: readonly GeoTIFF[],
  signal?: AbortSignal,
): Promise<number> {
  const covered = new Uint8Array(points.length)
  for (const tiff of tiffs) {
    signal?.throwIfAborted()
    const first = await tiff.getImage()
    const epsg = Number(first.getGeoKeys()?.ProjectedCSTypeGeoKey)
    if (!Number.isFinite(epsg)) continue
    const projection = roadProjection(epsg)
    const xy = points.map((p) => projection.forward(p) as [number, number])
    const [ox, oy] = first.getOrigin()
    const [rx, ry] = first.getResolution()
    const xs = xy.map((p) => p[0]),
      ys = xy.map((p) => p[1])
    const spanX = Math.max(...xs) - Math.min(...xs),
      spanY = Math.max(...ys) - Math.min(...ys)
    const wanted = Math.max(Math.abs(rx), Math.min(spanX, spanY) / DEM_CHECK_SAMPLES)
    // Overviews by their width, never their IFD number: a file may interleave masks.
    const count = await tiff.getImageCount()
    const images: GeoTIFFImage[] = []
    for (let i = 0; i < count; i++) {
      const image = await tiff.getImage(i)
      const { NewSubfileType: kind = 0 } = image.fileDirectory as { NewSubfileType?: number }
      if (i === 0 || (kind & 1 && !(kind & 4))) images.push(image)
    }
    images.sort((a, b) => b.getWidth() - a.getWidth())
    const pixelsFor = (image: (typeof images)[number]) => {
      const sx = first.getWidth() / image.getWidth(),
        sy = first.getHeight() / image.getHeight()
      return (spanX / Math.abs(rx * sx) + 2) * (spanY / Math.abs(ry * sy) + 2)
    }
    // The coarsest overview fine enough for the sample, then coarser while its window is too large.
    let pick = 0
    images.forEach((image, i) => {
      if (Math.abs(rx) * (first.getWidth() / image.getWidth()) <= wanted) pick = i
    })
    while (pick < images.length - 1 && pixelsFor(images[pick]) > DEM_CHECK_MAX_PIXELS) pick++
    const chosen = images[pick]
    if (pixelsFor(chosen) > DEM_CHECK_MAX_PIXELS) continue
    const sx = rx * (first.getWidth() / chosen.getWidth()),
      sy = ry * (first.getHeight() / chosen.getHeight())
    const cols = xy.map(([x]) => Math.floor((x - ox) / sx)),
      rows = xy.map(([, y]) => Math.floor((y - oy) / sy))
    const left = Math.max(0, Math.min(...cols)),
      top = Math.max(0, Math.min(...rows))
    const right = Math.min(chosen.getWidth(), Math.max(...cols) + 1),
      bottom = Math.min(chosen.getHeight(), Math.max(...rows) + 1)
    if (left >= right || top >= bottom) continue
    const values = (await chosen.readRasters({
      window: [left, top, right, bottom],
      samples: [0],
      interleave: true,
      signal,
    })) as unknown as ArrayLike<number>
    const nodata = chosen.getGDALNoData() ?? first.getGDALNoData()
    const width = right - left
    for (let i = 0; i < points.length; i++) {
      const col = cols[i],
        row = rows[i]
      if (covered[i] || col < left || col >= right || row < top || row >= bottom) continue
      const v = Number(values[(row - top) * width + col - left])
      if (Number.isFinite(v) && v !== nodata && v >= -12000 && v <= 12000) covered[i] = 1
    }
  }
  return covered.reduce((n, v) => n + v, 0) / Math.max(1, points.length)
}

/** How much of `ring` (lon/lat) GEM-15 has elevations over, from its COGs' overviews. */
export async function checkGem15Coverage(
  ring: readonly Coordinate[],
  open: (url: string) => Promise<GeoTIFF | null>,
  signal?: AbortSignal,
): Promise<DemAvailability> {
  const cells = gem15CellsFor(ring)
  if (cells.length > GEM15_MAX_CELLS)
    return {
      state: 'too-large',
      reason: `The area crosses ${cells.length} GEM-15 cells; it reads at most ${GEM15_MAX_CELLS} at once.`,
    }
  const tiffs = (await Promise.all(cells.map((cell) => open(cell.dtmUrl)))).filter((t): t is GeoTIFF => !!t)
  signal?.throwIfAborted()
  if (!tiffs.length) return { state: 'none', reason: 'GEM-15 publishes no cell here (open water, or outside it).' }
  const share = await sampledShare(samplePoints(ring), tiffs, signal)
  return share < DEM_MIN_SHARE
    ? { state: 'none', reason: 'GEM-15 has no elevations here: water, snow and ice, or ground it left out.' }
    : { state: 'measured', share, how: "GEM-15's overviews" }
}
