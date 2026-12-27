import proj4 from 'proj4'
import { projectionDefinition } from '@/lib/geo/projectedCrs'
import { binaryGrid } from '@/lib/geo/observationGrid'
import { earlier, later, site } from './study'

export const labels = site.labels
export const methods = { lite25: 'SEN2SRLite · 2.5 m', lite10: 'SEN2SRLite · 10 m', interp: 'Bilinear · 2.5 m' }
export type Side = keyof typeof labels
export type Method = keyof typeof methods
export type Metric = 'dNBR' | 'MNDWI'
export interface Request {
  side: Side
  metric: Metric
  method: Method
}
export type Point = [number, number]
export type Selection = { column: number; row: number; width: number; height: number }
export const full: Selection = { column: 0, row: 0, width: 200, height: 200 }
export const EPSG = site.epsg
const crs = proj4(projectionDefinition(EPSG), 'EPSG:4326')
const north = site.north
const west = (side: Side) => site.west + (side === 'east' ? 2000 : 0)
export const hectares = (m2: number) => (Math.round(m2 / 100) / 100).toFixed(2) + ' ha'
export const lngLat = (x: number, y: number) => crs.forward<Point>([x, y])
export function corners(left: number, top: number, w: number, h: number): [Point, Point, Point, Point] {
  return [lngLat(left, top), lngLat(left + w, top), lngLat(left + w, top - h), lngLat(left, top - h)]
}
export function coordinates(side: Side, area: Selection = full) {
  return corners(west(side) + area.column * 10, north - area.row * 10, area.width * 10, area.height * 10)
}
/** Fractional native grid position. Keep sub-pixel offsets for the model probe. */
export function position(side: Side, ll: Point): Point | null {
  const [x, y] = crs.inverse(ll)
  const col = (x - west(side)) / 10,
    row = (north - y) / 10
  return col >= 0 && row >= 0 && col < 200 && row < 200 ? [col, row] : null
}
export function rectangle(a: Point, b: Point): Selection {
  const column = Math.floor(Math.min(a[0], b[0])),
    row = Math.floor(Math.min(a[1], b[1]))
  return {
    column,
    row,
    width: Math.floor(Math.max(a[0], b[0])) - column + 1,
    height: Math.floor(Math.max(a[1], b[1])) - row + 1,
  }
}
function normalized(a: number, b: number, scl: number) {
  if (!a || !b || scl < 4 || scl > 7) return NaN
  const x = a * 0.0001,
    y = b * 0.0001
  return Math.fround((x - y) / (x + y))
}
/** The original NIR and green bands are 10 m. SWIR and scene classes cover 2 × 2 cells. */
export function decodeScene(raw: Record<string, string>) {
  const band = (key: string, length = 10000) => binaryGrid(raw[key], length, 'unsigned')
  const n0 = band(earlier.value + 'nir', 40000),
    b0 = band(earlier.value + 'swir22'),
    s0 = band(earlier.value + 'scl')
  const n1 = band(later.value + 'nir', 40000),
    b1 = band(later.value + 'swir22'),
    s1 = band(later.value + 'scl')
  const g1 = band(later.value + 'green', 40000),
    w1 = band(later.value + 'swir16')
  const dNBR = new Float64Array(40000),
    MNDWI = new Float32Array(40000),
    water = new Uint8Array(40000)
  for (let i = 0; i < 40000; i++) {
    const j = Math.floor(i / 400) * 100 + Math.floor((i % 200) / 2)
    dNBR[i] = normalized(n0[i], b0[j], s0[j]) - normalized(n1[i], b1[j], s1[j])
    MNDWI[i] = normalized(g1[i], w1[j], s1[j])
    water[i] = Number(s0[j] === 6 && s1[j] === 6)
  }
  return { dNBR, MNDWI, water }
}
export type Scene = ReturnType<typeof decodeScene>
export const subdivision = (method: Method) => (method === 'lite10' ? 1 : 4)
export const codes = { neither: 0, original: 1, comparison: 2, both: 3, excluded: 254, missing: 255 } as const
export interface Study extends Request {
  scene: Scene
  candidate: Float32Array
}
export interface Filters {
  threshold: number
  exclude: boolean
  area: Selection
}
/** Evaluate both decisions on identical ground. The original decision covers its full 10 m footprint. */
export function analyse({ side, metric, method, scene, candidate }: Study, { threshold, exclude, area }: Filters) {
  const scale = subdivision(method),
    cellM = 10 / scale,
    stride = 200 * scale
  const { row, column, width, height } = area
  if (
    candidate.length !== stride * stride ||
    !Number.isFinite(threshold) ||
    ![column, row, width, height].every(Number.isInteger) ||
    column < 0 ||
    row < 0 ||
    width < 1 ||
    height < 1 ||
    row + height > 200 ||
    column + width > 200
  )
    throw Error('Invalid Sentinel-2 grid or extent')
  const reference = scene[metric]
  const values = new Uint8Array(width * height * scale * scale)
  const counts = new Uint32Array(256)
  const mask = exclude && metric === 'dNBR'
  let wet = 0
  for (let y = 0; y < height * scale; y++) {
    const base = (row + Math.floor(y / scale)) * 200 + column
    const fine = (row * scale + y) * stride + column * scale
    for (let x = 0; x < width * scale; x++) {
      const i = base + Math.floor(x / scale),
        a = reference[i],
        b = candidate[fine + x]
      const valid = Number.isFinite(a) && Number.isFinite(b)
      const water = metric === 'dNBR' && scene.water[i] === 1
      if (valid && water && a >= threshold) wet += cellM ** 2
      const code = !valid
        ? codes.missing
        : mask && water
          ? codes.excluded
          : Number(a >= threshold) + 2 * Number(b >= threshold)
      values[y * width * scale + x] = code
      counts[code]++
    }
  }
  const m2 = (code: number) => counts[code] * cellM ** 2
  const m = {
    neither: m2(codes.neither),
    referenceOnly: m2(codes.original),
    candidateOnly: m2(codes.comparison),
    both: m2(codes.both),
    excluded: m2(codes.excluded),
    missing: m2(codes.missing),
  }
  const grid = {
    left: west(side) + column * 10,
    top: north - row * 10,
    width: width * scale,
    height: height * scale,
    values,
    cellM,
  }
  return {
    grid,
    side,
    metric,
    method,
    threshold,
    exclude: mask,
    area,
    m,
    wet,
    usable: m.neither + m.both + m.referenceOnly + m.candidateOnly,
    original: m.both + m.referenceOnly,
    model: m.both + m.candidateOnly,
    different: m.referenceOnly + m.candidateOnly,
  }
}
export type Result = ReturnType<typeof analyse>
