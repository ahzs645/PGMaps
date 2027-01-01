/**
 * One map tile of ground made from more than one elevation source, best first: a LiDAR file the person
 * added, NRCan's 1 m LiDAR, then the general elevation everywhere else. Every cell keeps which it came
 * from, so contours, slope and what the page says about them can each follow their own source.
 *
 * DOM- and network-free: heights are passed in as Web Mercator tiles of `TILE` × `TILE` cells.
 */
import { SLOPE, slopeClass } from '@/lib/forestry/openGround/classes'

export const TILE = 256
/** The general elevation is no finer than this zoom, about 22 m a cell in central BC. */
export const GENERAL_ZOOM = 12
/** LiDAR is read from this zoom, about 11 m a cell. Zoomed out further it shows nothing more. */
export const LIDAR_ZOOM = 13
/** The finest tiles made, about 1.4 m a cell. */
export const GROUND_MAX_ZOOM = 16
/** One tile at this zoom, about 45 km across, says where NRCan has LiDAR before any is read. */
export const COVER_ZOOM = 9

const EARTH_M = 40_075_016.685578488
/** Where a cell's height came from. */
export const FROM = { nothing: 0, general: 1, lidar: 2, file: 3 } as const
export interface Ground {
  heights: Float32Array
  from: Uint8Array
}
export const isFine = (from: number) => from >= FROM.lidar

/** The tile's outer edges in Web Mercator metres: west, south, east, north. */
export function tileBox(z: number, x: number, y: number): [number, number, number, number] {
  const side = EARTH_M / 2 ** z
  return [-EARTH_M / 2 + x * side, EARTH_M / 2 - (y + 1) * side, -EARTH_M / 2 + (x + 1) * side, EARTH_M / 2 - y * side]
}
export function tileAt(lng: number, lat: number, z: number): [x: number, y: number] {
  const n = 2 ** z
  return [((lng + 180) / 360) * n, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n]
}
/** A cell's size on the ground, in metres. */
export function cellM(z: number, y: number) {
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z)))
  return (EARTH_M / 2 ** z / TILE) * Math.cos(lat)
}

/** NRCan's 1 m bare-earth heights for exactly one tile's cells. Only the tile's box is sent. */
export function lidarUrl(z: number, x: number, y: number) {
  const [west, south, east, north] = tileBox(z, x, y)
  const cell = (east - west) / TILE
  // The box runs from the first cell's middle to the last one's, a hair over so rounding keeps both.
  const [half, hair] = [cell / 2, cell / 50]
  const box = [west + half, south + half - hair, east - half + hair, north - half]
  return (
    'https://datacube.services.geo.ca/wrapper/ogc/elevation-hrdem-mosaic?service=WCS&version=1.1.1' +
    '&request=GetCoverage&identifier=dtm&format=image/geotiff' +
    `&BoundingBox=${box.map((n) => n.toFixed(4)).join(',')},urn:ogc:def:crs:EPSG::3857` +
    `&GridBaseCRS=urn:ogc:def:crs:EPSG::3857&GridOffsets=${cell},${-cell}`
  )
}

/** Whether any of a tile is inside the LiDAR a cover tile shows, a cell of it to spare. */
export function coverReaches(cover: Uint8Array, z: number, x: number, y: number) {
  const k = 2 ** (z - COVER_ZOOM)
  const [left, top] = [((x % k) * TILE) / k, ((y % k) * TILE) / k]
  const last = (from: number) => Math.min(TILE - 1, Math.ceil(from + TILE / k))
  for (let r = Math.max(0, Math.floor(top) - 1); r <= last(top); r++)
    for (let c = Math.max(0, Math.floor(left) - 1); c <= last(left); c++) if (cover[r * TILE + c]) return true
  return false
}

const cubic = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))

/**
 * The part of a coarser tile one of its descendants covers, drawn smoothly between its cells so the
 * shading and slope show no facets. `at` answers cells past the tile's edge from its neighbours.
 */
export function enlarge(at: (col: number, row: number) => number, dz: number, x: number, y: number): Float32Array {
  const k = 2 ** dz
  const [left, top] = [((x % k) * TILE) / k, ((y % k) * TILE) / k]
  const out = new Float32Array(TILE * TILE)
  // The middle of a cell sits half a cell in, in both tiles.
  const place = (i: number, from: number) => from + (i + 0.5) / k - 0.5
  for (let r = 0; r < TILE; r++) {
    const v = place(r, top)
    const r0 = Math.floor(v)
    for (let c = 0; c < TILE; c++) {
      const u = place(c, left)
      const c0 = Math.floor(u)
      const rows = [-1, 0, 1, 2].map((dr) =>
        cubic(at(c0 - 1, r0 + dr), at(c0, r0 + dr), at(c0 + 1, r0 + dr), at(c0 + 2, r0 + dr), u - c0),
      )
      out[r * TILE + c] = cubic(rows[0], rows[1], rows[2], rows[3], v - r0)
    }
  }
  return out
}

/** The easing beside LiDAR is this many metres long for each metre the two disagree, within limits. */
const EASE = { perM: 12, least: 25, most: 150 }

/**
 * The best height for each cell. Two surveys never agree exactly where they meet, and the step
 * would draw as a cliff, so the general ground beside LiDAR is eased to it, over a longer way the
 * more they disagree. LiDAR itself is never changed.
 */
export function mix(
  general: Float32Array | null,
  lidar: Float32Array | null,
  file: Float32Array | null,
  cell: number,
  beside?: Beside,
): Ground {
  const heights = new Float32Array(TILE * TILE).fill(NaN)
  const from = new Uint8Array(TILE * TILE)
  const pad = beside?.pad ?? 0
  const w = TILE + 2 * pad
  /** How far the nearest LiDAR is above the general ground, and how many cells away. */
  const off = beside ? beside.off.slice() : new Float32Array(w * w).fill(NaN)
  const far = Float32Array.from(off, (d) => (Number.isNaN(d) ? Infinity : 0))
  for (let i = 0; i < heights.length; i++) {
    const g = general ? general[i] : NaN
    const best = file && !Number.isNaN(file[i]) ? FROM.file : lidar && !Number.isNaN(lidar[i]) ? FROM.lidar : 0
    if (best) {
      heights[i] = (best === FROM.file ? file! : lidar!)[i]
      from[i] = best
      const at = (Math.floor(i / TILE) + pad) * w + (i % TILE) + pad
      if (!Number.isNaN(g)) [off[at], far[at]] = [heights[i] - g, 0]
    } else if (!Number.isNaN(g)) {
      heights[i] = g
      from[i] = FROM.general
    }
  }
  if (!general || !from.includes(FROM.general) || !far.includes(0)) return { heights, from }
  // The nearest LiDAR cell's difference, spread out in two passes.
  const near = (i: number, j: number, step: number) => {
    if (far[j] + step < far[i]) [far[i], off[i]] = [far[j] + step, off[j]]
  }
  for (let r = 0; r < w; r++)
    for (let c = 0; c < w; c++) {
      const i = r * w + c
      if (c > 0) near(i, i - 1, 1)
      if (r > 0) near(i, i - w, 1)
      if (r > 0 && c > 0) near(i, i - w - 1, Math.SQRT2)
      if (r > 0 && c < w - 1) near(i, i - w + 1, Math.SQRT2)
    }
  for (let r = w - 1; r >= 0; r--)
    for (let c = w - 1; c >= 0; c--) {
      const i = r * w + c
      if (c < w - 1) near(i, i + 1, 1)
      if (r < w - 1) near(i, i + w, 1)
      if (r < w - 1 && c < w - 1) near(i, i + w + 1, Math.SQRT2)
      if (r < w - 1 && c > 0) near(i, i + w - 1, Math.SQRT2)
    }
  for (let i = 0; i < heights.length; i++) {
    if (from[i] !== FROM.general) continue
    const at = (Math.floor(i / TILE) + pad) * w + (i % TILE) + pad
    const t = (far[at] * cell) / Math.min(EASE.most, Math.max(EASE.least, EASE.perM * Math.abs(off[at])))
    if (t < 1) heights[i] += off[at] * (1 - t * t * (3 - 2 * t))
  }
  return { heights, from }
}

/** The difference LiDAR makes in the cells round a tile, so the easing crosses its edges. */
export interface Beside {
  /** Cells added on each side; `off` is that much larger, and NaN inside the tile and where there is no LiDAR. */
  pad: number
  off: Float32Array
}
/** `at(dx, dy)` is the difference over the tile that many away, or null for none. */
export function besideOf(cell: number, at: (dx: number, dy: number) => Float32Array | null): Beside | undefined {
  const pad = Math.min(TILE, Math.ceil(EASE.most / cell))
  const w = TILE + 2 * pad
  const off = new Float32Array(w * w).fill(NaN)
  let any = false
  for (const dx of [-1, 0, 1])
    for (const dy of [-1, 0, 1]) {
      const tile = dx || dy ? at(dx, dy) : null
      if (!tile) continue
      any = true
      const span = (d: number) => (d < 0 ? [TILE - pad, TILE] : d > 0 ? [0, pad] : [0, TILE])
      const [[c0, c1], [r0, r1]] = [span(dx), span(dy)]
      for (let r = r0; r < r1; r++)
        off.set(tile.subarray(r * TILE + c0, r * TILE + c1), (r + pad + dy * TILE) * w + c0 + pad + dx * TILE)
    }
  return any ? { pad, off } : undefined
}

/** Only the cells of one kind of source, for contours that keep to what that source can show. */
export const only = ({ heights, from }: Ground, fine: boolean) =>
  heights.map((h, i) => (from[i] && isFine(from[i]) === fine ? h : NaN))

/** The heights as a Terrarium picture, which MapLibre shades. Cells with none sit at sea level. */
export function terrarium({ heights }: Pick<Ground, 'heights'>) {
  const out = new Uint8ClampedArray(heights.length * 4)
  for (let i = 0; i < heights.length; i++) {
    const v = Math.round(((Number.isNaN(heights[i]) ? 0 : heights[i]) + 32768) * 256)
    out[i * 4] = v >> 16
    out[i * 4 + 1] = (v >> 8) & 255
    out[i * 4 + 2] = v & 255
    out[i * 4 + 3] = 255
  }
  return out
}

/** Slope is taken over about this far each way: LiDAR steps over a log or a ditch, the rest over a cell. */
const SPAN_M = { fine: 5, general: 11 }
const RGB = SLOPE.map(({ color }) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)))

/** Slope in the forestry classes, ground under the first break left clear. */
export function slopePicture({ heights, from }: Ground, cell: number) {
  const out = new Uint8ClampedArray(heights.length * 4)
  const reach = (m: number) => Math.max(1, Math.round(m / cell))
  const [fine, general] = [reach(SPAN_M.fine), reach(SPAN_M.general)]
  const rise = (a: number, b: number, cells: number) => (cells ? (heights[b] - heights[a]) / (cells * cell) : 0)
  for (let r = 0; r < TILE; r++)
    for (let c = 0; c < TILE; c++) {
      const i = r * TILE + c
      const k = isFine(from[i]) ? fine : general
      const [w, e] = [Math.max(0, c - k), Math.min(TILE - 1, c + k)]
      const [n, s] = [Math.max(0, r - k), Math.min(TILE - 1, r + k)]
      const percent = 100 * Math.hypot(rise(r * TILE + w, r * TILE + e, e - w), rise(n * TILE + c, s * TILE + c, s - n))
      const place = slopeClass(percent)
      if (place < 2) continue
      out.set(RGB[place], i * 4)
      out[i * 4 + 3] = 255
    }
  return out
}

/** Metres between contours. 0 leaves it to the zoom and the source. */
export const SPACINGS = [0, 1, 2, 5, 10, 20] as const
export type Spacing = (typeof SPACINGS)[number]
/**
 * The general elevation cannot hold lines closer than this. Against LiDAR round Prince George it is
 * out by about 5 m (root mean square, December 2026), and lines want at least twice the error.
 */
export const GENERAL_LEAST_M = 10

/** Lines and heavier lines at a zoom, in metres. Zoomed out the spacing is always the zoom's own. */
export function contourSteps(z: number, fine: boolean, chosen: Spacing): [minor: number, major: number] {
  if (z < 11) return [100, 500]
  if (z < 12) return [50, 250]
  if (z < LIDAR_ZOOM) return [20, 100]
  const own = !fine ? 20 : z < 14 ? 10 : z < 15 ? 5 : 2
  const least = !fine ? GENERAL_LEAST_M : z < 14 ? 5 : z < 15 ? 2 : 1
  const minor = chosen ? Math.max(chosen, least) : own
  return [minor, minor * 5]
}
/** The spacings worth offering for what is in view. */
export const spacingsFor = (fine: boolean) => SPACINGS.filter((m) => fine || !m || m >= GENERAL_LEAST_M)
