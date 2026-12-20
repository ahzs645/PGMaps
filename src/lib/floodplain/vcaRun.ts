/**
 * Runs the valley confinement (`vca.ts`) in the browser on NRCan's MRDEM-30 (30 m, all of Canada,
 * a public COG in EPSG:3979; Open Government Licence – Canada), flooded's default elevation model,
 * with the Freshwater Atlas streams the public FWA API serves with fwapg's upstream area, mean annual
 * precipitation and bcfishpass's channel width (ODbL). This file holds the window maths, the stream
 * conversion and the picture; the reads are `vca.worker.ts`. DOM and network free.
 */
import proj4 from 'proj4'
import { FWA_API, FWA_API_CLIENT } from '@/lib/watershed/fwaApi'
import { burnPolygon, type GridPoint } from './grid'
import type { VcaStream } from './vca'

export const MRDEM_HREF = 'https://canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30/mrdem-30-dtm.tif'
export const MRDEM_CREDIT = 'Elevation: NRCan MRDEM-30 (Open Government Licence – Canada)'
/** The valley floors' credit in the map's ⓘ: part of the floodplain tiles' (`FLOODPLAIN_CREDIT`), so MapLibre shows it once. */
export const MRDEM_MAP_CREDIT = 'MRDEM-30 (OGL-Canada)'
export const FWA_STREAMS_CREDIT =
  'Streams: BC Freshwater Atlas via fwapg (Open Government Licence – BC); channel width from bcfishpass (ODbL)'
/** NAD83(CSRS) / Canada Atlas Lambert, MRDEM's grid. */
export const EPSG_3979 =
  '+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'
export const MRDEM_ORIGIN: [number, number] = [-2500020, 4000020]
export const MRDEM_CELL_M = 30
/** The largest window run at once, cells a side (45 km at 30 m): the cost distance and IDW grow with it. */
export const VCA_MAX_CELLS_A_SIDE = 1500
/** Smallest stream order read; flooded's catalogue runs order 2 and up, its examples order 3 or 4. */
export const VCA_DEFAULT_MIN_ORDER = 3

const toLcc = proj4('EPSG:4326', EPSG_3979)

export type LonLatBounds = [number, number, number, number]

export interface DemWindow {
  /** Pixel window on MRDEM's full-resolution grid: left, top, right, bottom (exclusive). */
  window: [number, number, number, number]
  width: number
  height: number
  /** Top-left corner in EPSG:3979. */
  origin: [number, number]
}

/** The MRDEM window covering lon/lat bounds, padded by `marginM` so streams just outside still count. */
export function demWindowFor(bounds: LonLatBounds, marginM = 1000): DemWindow {
  const [w, s, e, n] = bounds
  const xs: number[] = [],
    ys: number[] = []
  for (let i = 0; i <= 8; i++) {
    const t = i / 8
    for (const p of [
      [w + (e - w) * t, s],
      [w + (e - w) * t, n],
      [w, s + (n - s) * t],
      [e, s + (n - s) * t],
    ]) {
      const [x, y] = toLcc.forward(p)
      xs.push(x)
      ys.push(y)
    }
  }
  const left = Math.floor((Math.min(...xs) - marginM - MRDEM_ORIGIN[0]) / MRDEM_CELL_M)
  const right = Math.ceil((Math.max(...xs) + marginM - MRDEM_ORIGIN[0]) / MRDEM_CELL_M)
  const top = Math.floor((MRDEM_ORIGIN[1] - Math.max(...ys) - marginM) / MRDEM_CELL_M)
  const bottom = Math.ceil((MRDEM_ORIGIN[1] - Math.min(...ys) + marginM) / MRDEM_CELL_M)
  const width = right - left,
    height = bottom - top
  if (width > VCA_MAX_CELLS_A_SIDE || height > VCA_MAX_CELLS_A_SIDE)
    throw Error(
      `The area is ${Math.round((width * MRDEM_CELL_M) / 1000)} × ${Math.round((height * MRDEM_CELL_M) / 1000)} km; ` +
        `zoom in to ${(VCA_MAX_CELLS_A_SIDE * MRDEM_CELL_M) / 1000} km a side or less.`,
    )
  return {
    window: [left, top, right, bottom],
    width,
    height,
    origin: [MRDEM_ORIGIN[0] + left * MRDEM_CELL_M, MRDEM_ORIGIN[1] - top * MRDEM_CELL_M],
  }
}

/** The FWA API query for the streams in lon/lat bounds of at least `minOrder`. */
export function fwaStreamsUrl(bounds: LonLatBounds, minOrder: number): string {
  const params = new URLSearchParams({
    bbox: bounds.map((v) => v.toFixed(6)).join(','),
    properties: 'linear_feature_id,stream_order,upstream_area_ha,map_upstream,channel_width,gnis_name',
    filter: `stream_order>=${Math.max(1, Math.round(minOrder))}`,
    limit: '10000',
    client: FWA_API_CLIENT,
  })
  return `${FWA_API}/collections/whse_basemapping.fwa_streams_vw/items.json?${params}`
}

interface StreamFeature {
  geometry?: { type?: string; coordinates?: unknown } | null
  properties?: Record<string, unknown> | null
}

const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** FWA stream features (lon/lat, possibly with heights) on the window's grid; segments with no upstream area are left out. */
export function streamsOnWindow(features: StreamFeature[], dem: DemWindow): VcaStream[] {
  const toGrid = (p: number[]): GridPoint => {
    const [x, y] = toLcc.forward([p[0], p[1]])
    return [(x - dem.origin[0]) / MRDEM_CELL_M, (dem.origin[1] - y) / MRDEM_CELL_M]
  }
  const out: VcaStream[] = []
  for (const f of features) {
    const area = finite(f.properties?.upstream_area_ha)
    if (area === null || area <= 0 || !f.geometry) continue
    const lines =
      f.geometry.type === 'LineString'
        ? [f.geometry.coordinates as number[][]]
        : f.geometry.type === 'MultiLineString'
          ? (f.geometry.coordinates as number[][][])
          : []
    for (const line of lines)
      out.push({
        line: line.map(toGrid),
        upstreamAreaHa: area,
        precipMm: finite(f.properties?.map_upstream),
        channelWidthM: finite(f.properties?.channel_width),
      })
  }
  return out
}

export const VALLEY_COLOUR: [number, number, number, number] = [37, 116, 196, 170]

/**
 * The valley grid as a picture on a lon/lat-aligned box (a Web Mercator rectangle the map draws as
 * an image), each picture pixel taking the grid cell under its centre.
 */
export function valleyPicture(
  valley: Uint8Array,
  dem: DemWindow,
  bounds: LonLatBounds,
  width: number,
  height: number,
): Uint8ClampedArray {
  const [w, s, e, n] = bounds
  const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
  const latOf = (m: number) => (360 / Math.PI) * Math.atan(Math.exp(m)) - 90
  const top = mercY(n),
    bottom = mercY(s)
  const out = new Uint8ClampedArray(width * height * 4)
  for (let py = 0; py < height; py++) {
    const lat = latOf(top + ((py + 0.5) / height) * (bottom - top))
    for (let px = 0; px < width; px++) {
      const lon = w + ((px + 0.5) / width) * (e - w)
      const [x, y] = toLcc.forward([lon, lat])
      const c = Math.floor((x - dem.origin[0]) / MRDEM_CELL_M),
        r = Math.floor((dem.origin[1] - y) / MRDEM_CELL_M)
      if (c < 0 || r < 0 || c >= dem.width || r >= dem.height) continue
      const v = valley[r * dem.width + c]
      if (v !== 1) continue
      out.set(VALLEY_COLOUR, (py * width + px) * 4)
    }
  }
  return out
}

/** Valley hectares with cell centres inside the lon/lat bounds (the window itself is padded). */
export function valleyHaInside(valley: Uint8Array, dem: DemWindow, bounds: LonLatBounds): number {
  const [w, s, e, n] = bounds
  const ring: GridPoint[] = []
  const edge = (from: [number, number], to: [number, number]) => {
    for (let i = 0; i < 16; i++) {
      const t = i / 16
      const [x, y] = toLcc.forward([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t])
      ring.push([(x - dem.origin[0]) / MRDEM_CELL_M, (dem.origin[1] - y) / MRDEM_CELL_M])
    }
  }
  edge([w, s], [e, s])
  edge([e, s], [e, n])
  edge([e, n], [w, n])
  edge([w, n], [w, s])
  let cells = 0
  burnPolygon([ring], dem, (i) => {
    if (valley[i] === 1) cells++
  })
  return (cells * MRDEM_CELL_M * MRDEM_CELL_M) / 1e4
}
