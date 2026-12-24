/**
 * A field of readings (magnetics, gravity) drawn whole, where the shape matters more than any class:
 * its colours stretched over the grid or over what is on screen, evenly by value or equalised so each
 * colour covers the same ground, and lit from the side as if the readings were heights. The cells are
 * kept in 65,535 steps, so a new stretch is a new table and not a new read. DOM and network free;
 * docs/geophysics-rasters.md.
 */
import { cellValue, hexRgb } from './style'
import type { RasterValues } from './types'
import { crsProjection, windowCellOf, windowCorners, type LonLatBounds, type RasterWindow } from './window'

/** Readings on an evenly spaced Web Mercator grid, so one picture sits true at its four corners. */
export interface Field {
  /** 0: no reading. Else `low + (code - 1) * step`. */
  codes: Uint16Array
  low: number
  step: number
  width: number
  height: number
  /** Outer corner of the first cell and the cell size, Web Mercator metres. */
  corner: [number, number]
  cell: [number, number]
  /** How much neighbouring cells differ where the field is lively, in codes: what relief is scaled to. */
  roughness: number
}

const CODES = 65_535
/** Beyond this a value is a file's mark for no data, whatever the file says of it. */
const NO_READING = 1e30
/** Projecting every cell is slow; between points this far apart a projection is straight enough. */
const LATTICE = 16

export function fieldOf(source: RasterWindow, values?: Pick<RasterValues, 'scale' | 'offset' | 'nodata'>): Field {
  const window = source.epsg === 3857 ? source : toMercator(source)
  const none = new Set([...(values?.nodata ?? []), ...(window.nodata === null ? [] : [window.nodata])])
  const has = (raw: number) => Number.isFinite(raw) && Math.abs(raw) < NO_READING && !none.has(raw)
  let [least, most] = [Infinity, -Infinity]
  for (const raw of window.data) {
    if (!has(raw)) continue
    least = Math.min(least, raw)
    most = Math.max(most, raw)
  }
  const codes = new Uint16Array(window.data.length)
  const perCode = (most - least) / (CODES - 1) || 1
  window.data.forEach((raw, index) => {
    if (has(raw)) codes[index] = 1 + Math.round((raw - least) / perCode)
  })
  const { width, height, corner, cell } = window
  return {
    codes,
    low: least === Infinity ? 0 : cellValue(least, values),
    step: perCode * (values?.scale ?? 1),
    width,
    height,
    corner,
    cell,
    roughness: roughnessOf(codes, width),
  }
}

const ROUGH_SAMPLES = 20_000
const LIVELY = 0.9
function roughnessOf(codes: Uint16Array, width: number): number {
  const steps: number[] = []
  const every = Math.max(1, Math.floor(codes.length / ROUGH_SAMPLES))
  for (let at = 0; at + 1 < codes.length; at += every)
    if ((at + 1) % width && codes[at] && codes[at + 1]) steps.push(Math.abs(codes[at] - codes[at + 1]))
  steps.sort((a, b) => a - b)
  return steps[Math.floor(steps.length * LIVELY)] || 1
}

/** The nearest cell of a grid in another projection, on a Web Mercator grid of about the same size. */
function toMercator(window: RasterWindow): RasterWindow {
  const mercator = crsProjection(3857)
  // A projected edge is curved, so its middle can lie outside its corners.
  const edge: [number, number][] = []
  const PARTS = 16
  for (let part = 0; part <= PARTS; part++) {
    const [c, r] = [(window.width * part) / PARTS, (window.height * part) / PARTS]
    for (const [column, row] of [
      [c, 0],
      [c, window.height],
      [0, r],
      [window.width, r],
    ]) {
      const [corner] = windowCorners({
        ...window,
        corner: [window.corner[0] + column * window.cell[0], window.corner[1] + row * window.cell[1]],
      })
      edge.push(mercator.forward(corner) as [number, number])
    }
  }
  const [xs, ys] = [edge.map(([x]) => x), edge.map(([, y]) => y)]
  const [west, east, south, north] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const cell = Math.sqrt(((east - west) * (north - south)) / (window.width * window.height))
  const [width, height] = [Math.ceil((east - west) / cell), Math.ceil((north - south) / cell)]
  const cellOf = windowCellOf(window)
  const across = Math.ceil(width / LATTICE) + 1
  const points = Array.from({ length: (Math.ceil(height / LATTICE) + 1) * across }, (_, index) => {
    const [x, y] = [(index % across) * LATTICE, Math.floor(index / across) * LATTICE]
    const [lon, lat] = mercator.inverse([west + x * cell, north - y * cell])
    return cellOf(lon, lat)
  })
  const data = new Float32Array(width * height).fill(NaN)
  for (let row = 0; row < height; row++) {
    const down = (row + 0.5) / LATTICE
    for (let column = 0; column < width; column++) {
      const right = (column + 0.5) / LATTICE
      const at = Math.floor(down) * across + Math.floor(right)
      const [u, v] = [right % 1, down % 1]
      const blend = (axis: 0 | 1) =>
        (points[at][axis] * (1 - u) + points[at + 1][axis] * u) * (1 - v) +
        (points[at + across][axis] * (1 - u) + points[at + across + 1][axis] * u) * v
      const [c, r] = [Math.floor(blend(0)), Math.floor(blend(1))]
      if (c >= 0 && r >= 0 && c < window.width && r < window.height)
        data[row * width + column] = window.data[r * window.width + c]
    }
  }
  return { ...window, epsg: 3857, corner: [west, north], cell: [cell, -cell], width, height, data }
}

/** Columns and rows, the last ones left out. */
export type CellBox = [left: number, top: number, right: number, bottom: number]

/** The cells a view covers; null where it misses the field. */
export function cellsIn(field: Field, [west, south, east, north]: LonLatBounds): CellBox | null {
  const cellOf = windowCellOf({ ...field, epsg: 3857 })
  const [left, top] = cellOf(west, north)
  const [right, bottom] = cellOf(east, south)
  const box: CellBox = [
    Math.max(0, Math.floor(left)),
    Math.max(0, Math.floor(top)),
    Math.min(field.width, Math.ceil(right)),
    Math.min(field.height, Math.ceil(bottom)),
  ]
  return box[2] > box[0] && box[3] > box[1] ? box : null
}

/** The reading at a place; null where there is none. */
export function readingAt(field: Field, lon: number, lat: number): number | null {
  const [column, row] = windowCellOf({ ...field, epsg: 3857 })(lon, lat).map(Math.floor)
  if (column < 0 || row < 0 || column >= field.width || row >= field.height) return null
  const code = field.codes[row * field.width + column]
  return code ? field.low + (code - 1) * field.step : null
}

/** The share of cells past each end of an even stretch, so a few spikes do not take the colours. */
const TAIL = 0.005
const SHADES = 256

export interface Stretch {
  /** Each code's colour, 0 to 255. */
  table: Uint8Array
  /** The reading a share of the way along the colours, 0 to 1. */
  at: (share: number) => number
}

/** How readings take the colours, from the cells in `box` or, where that holds no readings, from all of them. */
export function stretchOf(field: Field, equalise: boolean, box: CellBox | null): Stretch {
  const counts = new Uint32Array(CODES + 1)
  const [left, top, right, bottom] = box ?? [0, 0, field.width, field.height]
  let total = 0
  for (let row = top; row < bottom; row++)
    for (let at = row * field.width + left; at < row * field.width + right; at++)
      if (field.codes[at]) {
        counts[field.codes[at]]++
        total++
      }
  if (!total && box) return stretchOf(field, equalise, null)
  const value = (code: number) => field.low + (code - 1) * field.step
  const codeAt = (share: number) => {
    let seen = 0
    for (let code = 1; code <= CODES; code++) {
      seen += counts[code]
      if (seen > share * total || seen === total) return code
    }
    return CODES
  }
  const table = new Uint8Array(CODES + 1)
  if (equalise) {
    let below = 0
    for (let code = 1; code <= CODES; code++) {
      table[code] = Math.min(SHADES - 1, Math.floor(((below + counts[code] / 2) / Math.max(1, total)) * SHADES))
      below += counts[code]
    }
    return { table, at: (share) => value(codeAt(share)) }
  }
  const [low, high] = [codeAt(TAIL), codeAt(1 - TAIL)]
  for (let code = 1; code <= CODES; code++)
    table[code] = Math.round(Math.min(1, Math.max(0, (code - low) / Math.max(1, high - low))) * (SHADES - 1))
  return { table, at: (share) => value(low + (high - low) * share) }
}

/** 256 colours along a ramp's stops. */
export function shadesOf(stops: readonly string[]): Uint8Array {
  const shades = new Uint8Array(SHADES * 3)
  const rgb = stops.map(hexRgb)
  for (let shade = 0; shade < SHADES; shade++) {
    const along = (shade / (SHADES - 1)) * (rgb.length - 1)
    const from = Math.min(rgb.length - 2, Math.floor(along))
    shades.set(
      [0, 1, 2].map((part) => Math.round(rgb[from][part] + (rgb[from + 1][part] - rgb[from][part]) * (along - from))),
      shade * 3,
    )
  }
  return shades
}

const SUN_HEIGHT = Math.PI / 4
/** The steepness a lively cell is drawn with. */
const RELIEF = 0.7
const DARKEST = 0.35
const BRIGHTEST = 1.35

/** The field as a picture. `sun` is the bearing the light comes from, in degrees; null for flat colour. */
export function paintField(
  { codes, width, height, roughness }: Field,
  { table }: Stretch,
  shades: Uint8Array,
  sun: number | null,
): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(codes.length * 4)
  const bearing = ((sun ?? 0) * Math.PI) / 180
  const east = Math.sin(bearing) * Math.cos(SUN_HEIGHT)
  const north = Math.cos(bearing) * Math.cos(SUN_HEIGHT)
  const up = Math.sin(SUN_HEIGHT)
  const steepness = RELIEF / roughness / 2
  for (let row = 0, at = 0; row < height; row++)
    for (let column = 0; column < width; column++, at++) {
      const code = codes[at]
      if (!code) continue
      let light = 1
      if (sun !== null) {
        // Beside a gap the field is taken as level, so the gap's edge is not drawn as a cliff.
        const rise = (ahead: number, behind: number) => (ahead && behind ? (ahead - behind) * steepness : 0)
        const toEast = column && column < width - 1 ? rise(codes[at + 1], codes[at - 1]) : 0
        const toNorth = row && row < height - 1 ? rise(codes[at - width], codes[at + width]) : 0
        light = (up - toEast * east - toNorth * north) / Math.sqrt(1 + toEast * toEast + toNorth * toNorth) / up
        light = Math.min(BRIGHTEST, Math.max(DARKEST, light))
      }
      const shade = table[code] * 3
      const pixel = at * 4
      rgba[pixel] = shades[shade] * light
      rgba[pixel + 1] = shades[shade + 1] * light
      rgba[pixel + 2] = shades[shade + 2] * light
      rgba[pixel + 3] = 255
    }
  return rgba
}
