import { csvRows } from '@pgmaps/geo-toolkit/export'
import type { PointSceneProps } from '@pgmaps/geo-toolkit/visualizations/react'
import { resolveRamp, type Range } from '../attributes'
import { tileNumber } from './overlays'
import { cellCentre, gridBounds, type Frame, type Product } from './products'

export type Sheet = Product & {
  visible: boolean
  range: Range | null
  mask: boolean
  reverse: boolean
}

export const toSheet = (product: Product): Sheet => ({
  ...product,
  visible: true,
  range: null,
  mask: false,
  reverse: false,
})
export const colourRange = (sheet: Sheet) => sheet.range ?? sheet.domain
export const masked = (sheet: Sheet, value: number) =>
  !!(sheet.mask && sheet.range && (value < sheet.range[0] || value > sheet.range[1]))

export function moveSheet(sheets: Sheet[], index: number, step: -1 | 1) {
  const target = index + step
  if (!sheets[index] || !sheets[target]) return sheets
  const next = sheets.slice()
  next.splice(target, 0, ...next.splice(index, 1))
  return next
}

export interface StackSettings {
  mode: 'flat' | 'relief'
  gap: number
  gain: number
  markMissing: boolean
}

// Use a one-sided derivative at edges and a neutral slope with no contributing neighbour.
function slope(a: number, centre: number, b: number) {
  if (Number.isFinite(a)) return Number.isFinite(b) ? (b - a) / 2 : centre - a
  return Number.isFinite(b) ? b - centre : 0
}

// Light the tops from the northwest, 45° above the horizon.
export function reliefLight(grid: Float64Array, i: number, width: number, gain: number) {
  const x = i % width
  const dx = gain * slope(x > 0 ? grid[i - 1] : NaN, grid[i], x < width - 1 ? grid[i + 1] : NaN)
  const dy = gain * slope(i + width < grid.length ? grid[i + width] : NaN, grid[i], i >= width ? grid[i - width] : NaN)
  const diffuse = (0.5 * (dx - dy) + Math.SQRT1_2) / Math.hypot(dx, dy, 1)
  return 0.6 + 0.5 * Math.max(0, diffuse)
}

export const NO_DATA_RGB = [103, 117, 133] as const
const thickness = 0.075

interface Plane {
  sheet: Sheet
  layer: number
  gain: number
  base: number
  rgb: Uint8Array
}

interface Columns {
  planes: Plane[]
  step: number
  markMissing: boolean
  positions: Float32Array
  heights: Float32Array
  colors: Uint8Array
  records: Uint32Array
  lookup: Map<number, Uint32Array>
}

// Shade each native pixel once, including a 1 m pixel displayed as four smaller columns.
function shade(frame: Frame, sheet: Sheet, gain: number, previous?: Plane) {
  const range = colourRange(sheet)
  if (
    previous &&
    previous.gain === gain &&
    previous.sheet.grid === sheet.grid &&
    previous.sheet.values === sheet.values &&
    previous.sheet.ramp === sheet.ramp &&
    previous.sheet.reverse === sheet.reverse &&
    colourRange(previous.sheet) === range
  )
    return previous.rgb
  const scale = range ? resolveRamp(range, sheet.ramp, sheet.reverse) : null
  const width = sheet.grid?.width ?? frame.width
  const slope = gain / (sheet.grid?.resolution ?? 1)
  const rgb = new Uint8Array(sheet.values.length * 3)
  for (let i = 0; i < sheet.values.length; i++) {
    const v = sheet.values[i]
    const offset = i * 3
    if (!Number.isFinite(v) || !scale) rgb.set(NO_DATA_RGB, offset)
    else {
      scale.writeRgb(rgb, offset, v)
      if (!slope) continue
      const factor = reliefLight(sheet.values, i, width, slope)
      for (let c = offset; c < offset + 3; c++) rgb[c] = Math.min(255, Math.round(rgb[c] * factor))
    }
  }
  return rgb
}

function sameColumns(a: Plane, b: Plane) {
  return (
    a.layer === b.layer &&
    a.base === b.base &&
    a.gain === b.gain &&
    a.sheet.values === b.sheet.values &&
    a.sheet.grid === b.sheet.grid &&
    a.sheet.domain === b.sheet.domain &&
    (a.sheet.mask ? a.sheet.range : null) === (b.sheet.mask ? b.sheet.range : null)
  )
}

function packColumns(frame: Frame, planes: Plane[], step: number, markMissing: boolean, previous?: Columns): Columns {
  // Stable XYZ and height arrays also let PointScene retain its GPU geometry on palette changes.
  const reuse =
    previous &&
    step === previous.step &&
    markMissing === previous.markMissing &&
    planes.length === previous.planes.length &&
    planes.every((plane, i) => sameColumns(plane, previous.planes[i]))
      ? previous
      : null
  if (reuse && planes.every((plane, i) => plane.rgb === reuse.planes[i].rgb)) return reuse
  const columns = frame.width / step
  const area = (columns * frame.height) / step
  const capacity = area * planes.length
  const positions = reuse?.positions ?? new Float32Array(capacity * 3)
  const heights = reuse?.heights ?? new Float32Array(capacity)
  const records = reuse?.records ?? new Uint32Array(capacity)
  const lookup = reuse?.lookup ?? new Map<number, Uint32Array>()
  const colors = new Uint8Array(reuse?.colors.length ?? capacity * 3)
  let n = 0
  for (const { sheet, base, layer, gain, rgb } of planes) {
    const grid = sheet.grid ?? frame
    const repeats = (sheet.grid?.resolution ?? 1) / step
    const left = (grid.west - frame.west) / step
    const top = (frame.north - grid.north) / step
    const min = sheet.domain?.[0] ?? 0
    const indices = reuse ? null : new Uint32Array(area)
    if (indices) lookup.set(layer, indices)
    // Validated input grids are aligned crops of the frame. Walk display rows
    // north to south so the draw and picking order is stable across masks.
    for (let y = 0; y < grid.height * repeats; y++) {
      const sourceRow = Math.floor(y / repeats) * grid.width
      const displayRow = (y + top) * columns + left
      for (let x = 0; x < grid.width * repeats; x++) {
        const index = sourceRow + Math.floor(x / repeats)
        const value = sheet.values[index]
        const missing = !Number.isFinite(value)
        if (missing ? !markMissing : masked(sheet, value)) continue
        const offset = 3 * n
        if (indices) {
          const height = thickness + (gain && !missing ? gain * (value - min) : 0)
          positions[offset] = (left + x + 0.5) * step
          positions[offset + 1] = frame.height - (top + y + 0.5) * step
          positions[offset + 2] = base + height / 2
          heights[n] = height
          records[n] = layer * area + displayRow + x
          indices[displayRow + x] = n + 1
        }
        colors[offset] = rgb[index * 3]
        colors[offset + 1] = rgb[index * 3 + 1]
        colors[offset + 2] = rgb[index * 3 + 2]
        n++
      }
    }
  }
  return {
    planes,
    step,
    markMissing,
    lookup,
    positions: reuse?.positions ?? positions.subarray(0, n * 3),
    heights: reuse?.heights ?? heights.subarray(0, n),
    records: reuse?.records ?? records.subarray(0, n),
    colors: colors.subarray(0, n * 3),
  }
}

/** Only the last visible planes belong to this canvas. Never retain prior slider values or other plots. */
export function stackRenderer(frame: Frame) {
  const cache: { columns?: Columns } = {}
  return (sheets: Sheet[], settings: StackSettings) => rasterStack(frame, sheets, settings, cache)
}

/** The first sheet is on top. Each sheet starts at its own minimum, separated by a display
 * gap. Only the unshifted source values are used in the scale, picker and exported data. */
export function rasterStack(frame: Frame, sheets: Sheet[], settings: StackSettings, cache?: { columns?: Columns }) {
  const { width, height } = frame
  // PointScene uses one width for all columns. When grids differ, draw each metre
  // cell as a 2 × 2 block of identical half-metre columns. All analysis, shading,
  // readouts and downloads still address the original source cells.
  const step = Math.min(1, ...sheets.map((s) => s.grid?.resolution ?? 1))
  const columns = width / step
  const area = (columns * height) / step
  function nativeIndex(cell: number, sheet?: Sheet) {
    const grid = sheet?.grid
    const { west, north, width: w, height: h } = grid ?? frame
    const resolution = grid?.resolution ?? 1
    const x = Math.floor(((cell % columns) * step - (west - frame.west)) / resolution)
    const y = Math.floor((Math.floor(cell / columns) * step - (frame.north - north)) / resolution)
    return x >= 0 && y >= 0 && x < w && y < h ? y * w + x : -1
  }
  const planes: Plane[] = []
  const outline: number[] = []
  const faces: number[] = [],
    faceColours: number[] = []
  const tilePicks: { layer: number; cell: number }[] = []
  const bounds: PointSceneProps['bounds'] = [0, 0, 0, width, height, thickness]
  const bases = new Map<string, number>()
  let top = 0
  for (let k = sheets.length - 1; k >= 0; k--) {
    const sheet = sheets[k]
    if (!sheet.visible) continue
    const base = bases.size ? top + settings.gap : 0
    bases.set(sheet.id, base)
    const resolution = sheet.grid?.resolution ?? 1
    const nativeWidth = sheet.grid?.width ?? width
    const { left, right, top: north, bottom: south } = gridBounds(frame, sheet.grid)
    outline.push(left, south, base, right, south, base)
    outline.push(right, south, base, right, north, base)
    outline.push(right, north, base, left, north, base)
    outline.push(left, north, base, left, south, base)
    bounds[0] = Math.min(bounds[0], left)
    bounds[1] = Math.min(bounds[1], south)
    bounds[3] = Math.max(bounds[3], right)
    bounds[4] = Math.max(bounds[4], north)
    // The structural lattice has a fractional origin unrelated to the raster
    // lattice. Draw two native triangles per tile without snapping its edges.
    if (sheet.tile) {
      const range = colourRange(sheet)
      const scale = range ? resolveRamp(range, sheet.ramp, sheet.reverse) : null
      const rgb = new Uint8Array(3)
      const z = base + thickness
      top = z
      for (let i = 0; i < sheet.values.length; i++) {
        const v = sheet.values[i],
          missing = !Number.isFinite(v)
        if (missing ? !settings.markMissing : masked(sheet, v)) continue
        if (missing || !scale) rgb.set(NO_DATA_RGB)
        else scale.writeRgb(rgb, 0, v)
        const x = left + (i % nativeWidth) * resolution,
          y = north - Math.floor(i / nativeWidth) * resolution
        const r = x + resolution,
          b = y - resolution
        faces.push(x, y, z, x, b, z, r, b, z, x, y, z, r, b, z, r, y, z)
        for (let j = 0; j < 6; j++) faceColours.push(...rgb)
        outline.push(x, y, z, r, y, z, r, y, z, r, b, z, r, b, z, x, b, z, x, b, z, x, y, z)
        tilePicks.push({ layer: k, cell: i })
      }
      continue
    }
    const gain = settings.mode === 'relief' && sheet.metres ? settings.gain : 0
    const [min, max] = sheet.domain ?? [0, 0]
    top = base + thickness + (gain ? gain * (max - min) : 0)
    const previous = cache?.columns?.planes.find((p) => p.sheet.id === sheet.id)
    planes.push({ sheet, layer: k, base, gain, rgb: shade(frame, sheet, gain, previous) })
  }
  const packed = packColumns(frame, planes, step, settings.markMissing, cache?.columns)
  if (cache) cache.columns = packed
  const { positions, heights, colors, records, lookup } = packed
  const n = heights.length
  const lineColors = new Uint8Array(outline.length)
  for (let i = 0; i < lineColors.length; i += 3) lineColors.set([132, 170, 188], i)
  bounds[5] = Math.max(top, thickness)
  const triangles = tilePicks.length
    ? {
        positions: new Float32Array(faces),
        colors: new Uint8Array(faceColours),
        pickIndices: Int32Array.from({ length: tilePicks.length * 2 }, (_, i) => n + Math.floor(i / 2)),
      }
    : undefined
  return {
    geometry: {
      positions,
      colors,
      columnHeights: heights,
      voxelSize: step,
      triangles,
      lines: { positions: new Float32Array(outline), colors: lineColors },
      bounds,
    },
    count: n + tilePicks.length,
    bases,
    nativeIndex,
    pick(index: number | null) {
      if (index === null || index < 0) return null
      if (index >= n) return tilePicks[index - n] ?? null
      const record = records[index]
      return { layer: Math.floor(record / area), cell: record % area }
    },
    selection(layer: number, cell: number | null) {
      if (cell === null || cell < 0 || cell >= area) return null
      const idx = lookup.get(layer)?.[cell]
      return idx ? idx - 1 : null
    },
  }
}

export function sheetCsv(sheet: Sheet, frame: Frame, plot: string) {
  const rows: unknown[][] = [
    [
      'plot',
      'layer',
      'model',
      'crs',
      'centre_east_m',
      'centre_north_m',
      'cell_m',
      'value',
      'unit',
      'vertical_reference',
      'status',
      'source',
      ...(sheet.tile ? ['tile_id', 'metric'] : []),
    ],
  ]
  sheet.values.forEach((value, i) => {
    const valid = Number.isFinite(value)
    rows.push([
      plot,
      sheet.label,
      sheet.model ?? '',
      frame.crs,
      ...cellCentre(frame, i, sheet.grid),
      sheet.grid?.resolution ?? 1,
      valid ? value : null,
      sheet.tile?.unit ?? (sheet.metres ? 'm' : ''),
      sheet.tile ? '' : sheet.reference,
      !valid ? 'NoData' : masked(sheet, value) ? 'Masked' : 'Valid',
      sheet.source,
      ...(sheet.tile ? [tileNumber(i, sheet.grid!.width), sheet.tile.key] : []),
    ])
  })
  return csvRows(rows, { quote: 'needed' })
}
