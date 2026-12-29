import { albersToLngLat, lngLatToAlbers } from '@pgmaps/geo-toolkit/bc-albers'

/** See scripts/corridor/screening.py. BC Albers, top-left origin, one km per side. */
export interface Grid {
  width: number
  height: number
  west: number
  north: number
  date: string
  flags: Uint8Array
  wind: Uint8Array
  slope: Uint8Array
  reach: Uint16Array
  metres: Int16Array
}

export const LAND = 128
export const PROTECTED = 64
export const LINE = 32
export const PV = 15
export const MISSING = 255
export const NO_HEIGHT = -32768

export function decode(bytes: Uint8Array): Grid {
  const bad = new Error('The BC grid is incomplete or belongs to a different edition.')
  if (bytes.byteLength < 16) throw bad
  const { buffer, byteOffset: offset } = bytes.byteOffset % 2 === 0 ? bytes : new Uint8Array(bytes)
  const view = new DataView(buffer, offset, 16)
  const width = view.getUint16(4, true)
  const height = view.getUint16(6, true)
  const west = view.getUint16(8, true)
  const north = view.getUint16(10, true)
  const date = String(view.getUint32(12, true))
  const n = width * height
  if (
    view.getUint32(0) !== 0x42435331 ||
    width !== 1620 ||
    height !== 1380 ||
    west !== 260 ||
    north !== 1740 ||
    date.length !== 8 ||
    bytes.byteLength !== 16 + n * 7
  )
    throw bad
  const start = offset + 16
  const flags = new Uint8Array(buffer, start, n)
  const wind = new Uint8Array(buffer, start + n, n)
  const slope = new Uint8Array(buffer, start + 2 * n, n)
  const reach = new Uint16Array(buffer, start + 3 * n, n)
  const metres = new Int16Array(buffer, start + 5 * n, n)
  let size = 0
  for (let i = 0; i < n; i++) {
    if (!(flags[i] & LAND)) continue
    size++
    const solar = flags[i] & PV
    if ((solar !== 0 && (solar < 7 || solar > 13)) || reach[i] > 1001 || (slope[i] > 180 && slope[i] !== MISSING))
      throw bad
  }
  if (size < 930000 || size > 960000) throw bad
  return {
    width,
    height,
    west,
    north,
    date: date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6),
    flags,
    wind,
    slope,
    reach,
    metres,
  }
}

export function at(grid: Grid, x: number, y: number) {
  const column = Math.floor(x),
    row = Math.floor(y)
  if (column < 0 || column >= grid.width || row < 0 || row >= grid.height) return null
  const i = row * grid.width + column
  return grid.flags[i] & LAND ? i : null
}
export function fromLngLat(grid: Grid, lng: number, lat: number) {
  const [x, y] = lngLatToAlbers(lng, lat)
  return at(grid, x / 1000 - grid.west, grid.north - y / 1000)
}
export function centre(grid: Grid, i: number) {
  const x = grid.west + (i % grid.width) + 0.5
  const y = grid.north - Math.floor(i / grid.width) - 0.5
  return albersToLngLat(x * 1000, y * 1000)
}

export const stages = ['terrain', 'wind', 'solar', 'lines', 'exclusions', 'result'] as const
export type Stage = (typeof stages)[number]
export type Resource = 'either' | 'wind' | 'solar'
export type Limits = {
  resource: Resource
  wind: number
  solar: number
  distance: number
  slope: number
  parks: boolean
}
export const ANY_SLOPE = 31
export const defaults: Limits = {
  resource: 'either',
  wind: 7,
  solar: 1100,
  distance: 25,
  slope: ANY_SLOPE,
  parks: true,
}

// The same byte describes a cell to the renderer, the picker and the totals.
export const WIND = 1
export const SOLAR = 2
export const NEAR = 4
export const PARK = 8
export const STEEP = 16
export const PASS = 32
export const UNKNOWN = 64
export const resourceBits = (resource: Resource) =>
  resource === 'either' ? WIND | SOLAR : resource === 'wind' ? WIND : SOLAR

/** All percentages use the full mainland and island mask. Score a common
 * complete sample in every mode, so a mode change never changes coverage.
 * Count overlapping passes once and apply each exclusion only to survivors. */
export function screen(grid: Grid, limits: Limits) {
  const { flags, wind, slope, reach, metres } = grid
  const bits = new Uint8Array(flags.length)
  const distanceCurve = new Array<number>(101).fill(0)
  const windMin = Math.round(limits.wind * 10)
  const pvMin = limits.solar / 100
  const maxDistance = limits.distance * 10
  const maxSlope = limits.slope === ANY_SLOPE ? Infinity : limits.slope * 2
  const resource = resourceBits(limits.resource)
  let area = 0,
    unknown = 0,
    missingWind = 0,
    missingPV = 0,
    missingTerrain = 0
  let windy = 0,
    sunny = 0,
    either = 0,
    candidates = 0,
    near = 0,
    parks = 0,
    steep = 0
  let net = 0,
    netWind = 0,
    netSolar = 0,
    both = 0
  for (let i = 0; i < flags.length; i++) {
    const f = flags[i]
    if (!(f & LAND)) continue
    area++
    const pv = f & PV
    const noTerrain = metres[i] === NO_HEIGHT || slope[i] === MISSING
    if (!pv || wind[i] === MISSING || noTerrain) {
      unknown++
      if (!pv) missingPV++
      if (wind[i] === MISSING) missingWind++
      if (noTerrain) missingTerrain++
      bits[i] = LAND | UNKNOWN
      continue
    }
    let cell = LAND
    if (wind[i] >= windMin) {
      cell |= WIND
      windy++
    }
    if (pv >= pvMin) {
      cell |= SOLAR
      sunny++
    }
    if (reach[i] <= maxDistance) cell |= NEAR
    if (limits.parks && f & PROTECTED) cell |= PARK
    if (slope[i] >= maxSlope) cell |= STEEP
    if (cell & (WIND | SOLAR)) either++
    const kind = cell & resource
    if (kind) {
      candidates++
      if (!(cell & (PARK | STEEP)) && reach[i] <= 1000) distanceCurve[Math.ceil(reach[i] / 10)]++
      if (cell & NEAR) {
        near++
        if (cell & PARK) parks++
        else if (cell & STEEP) steep++
        else {
          net++
          if (kind & WIND) netWind++
          if (kind & SOLAR) netSolar++
          if (kind === (WIND | SOLAR)) both++
          cell |= PASS
        }
      }
    }
    bits[i] = cell
  }
  for (let i = 1; i < distanceCurve.length; i++) distanceCurve[i] += distanceCurve[i - 1]
  return {
    bits,
    area,
    unknown,
    missingWind,
    missingPV,
    missingTerrain,
    windy,
    sunny,
    either,
    candidates,
    near,
    parks,
    steep,
    net,
    netWind,
    netSolar,
    both,
    distanceCurve,
    resource,
  }
}
export type Result = ReturnType<typeof screen>
const integer = new Intl.NumberFormat('en-CA')
export const fmt = (value: number) => integer.format(value)
export const km2 = (value: number) => fmt(value) + ' km²'
export const share = (value: number, area: number) =>
  value > 0 && (value * 100) / area < 0.05 ? '<0.1%' : ((100 * value) / area).toFixed(1) + '%'
