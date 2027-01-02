import { rgb } from 'd3'
import {
  classifyTerrainPosition,
  depressionStorage,
  encodeTerrainPng,
  terrainPositionIndex,
  type TerrainDisplay,
  type TerrainPosition,
} from '@pgmaps/geo-toolkit/grids'
import { createScaleLegend, resolvePaletteScale } from '@pgmaps/geo-toolkit/scales'
import { formatMeasure } from '@/lib/format'
import type { LngLat } from '../types'
import { previewGrid } from './drainage'
import type { Surface } from './sources'

export const MODES = [
  { value: 'elevation', label: 'Elevation' },
  { value: 'hillshade', label: 'Hillshade' },
  { value: 'slope', label: 'Slope' },
  { value: 'aspect', label: 'Aspect' },
  { value: 'position', label: 'Position', title: 'Ridges and hollows' },
  { value: 'storage', label: 'Storage', title: 'Depression storage' },
] as const

export type Mode = (typeof MODES)[number]['value']
export const INITIAL_POSITION = { radiusM: 100, thresholdM: 0.5 }
export type PositionSettings = typeof INITIAL_POSITION
/** The largest gap bridged when averaging, as a share of the search circle: about 300 m² at a 100 m radius. */
const GAP_SHARE = 0.01
export const POSITIONS = {
  ridge: { label: 'Ridge', color: '#b35818' },
  neutral: { label: 'Near mean', color: '#f5f1df' },
  hollow: { label: 'Hollow', color: '#206b91' },
}
export const NO_STORAGE = '#e9e6dc'

function rgba(color: string) {
  const { r, g, b } = rgb(color)
  return [r, g, b, 255]
}

const ink = {
  ridge: rgba(POSITIONS.ridge.color),
  neutral: rgba(POSITIONS.neutral.color),
  hollow: rgba(POSITIONS.hollow.color),
}

function positionLayer(
  display: TerrainDisplay,
  surface: Surface,
  { radiusM, thresholdM }: PositionSettings,
  encode: typeof encodeTerrainPng,
) {
  const { grid, indexAt } = previewGrid(display)
  const minRadius = Math.max(display.grid.dx, display.grid.dy, surface.spacing ?? 0)
  const offsets =
    radiusM >= minRadius
      ? terrainPositionIndex(grid, radiusM, { maxGapShare: GAP_SHARE })
      : new Float64Array(grid.values.length).fill(NaN)
  const pixels = new Uint8ClampedArray(offsets.length * 4)
  const counts = { ridge: 0, neutral: 0, hollow: 0 }
  const classes: TerrainPosition[] = []
  for (const [i, value] of offsets.entries()) {
    const category = classifyTerrainPosition(value, thresholdM)
    classes.push(category)
    if (category === 'no-data') continue
    counts[category]++
    pixels.set(ink[category], i * 4)
  }
  const readAt = (coordinate: LngLat) => {
    const i = indexAt(coordinate)
    const category = classes[i]
    if (!category || category === 'no-data') return 'Position · No data'
    return (
      POSITIONS[category].label +
      ' · ' +
      formatMeasure(offsets[i], 'm', { maximumFractionDigits: 2, signDisplay: 'exceptZero' })
    )
  }
  return {
    kind: 'position' as const,
    radiusM,
    thresholdM,
    minRadius,
    counts,
    classes,
    offsets,
    readAt,
    pixels,
    url: encode(pixels, grid.width, grid.height),
  }
}

export function storageMeasure(value: number, unit = 'm') {
  if (value > 0 && value < 0.001) return '<0.001 ' + unit
  return formatMeasure(value, unit, { maximumFractionDigits: value < 1 ? 3 : value < 100 ? 2 : 0, fallback: 'No data' })
}

function storageLayer(display: TerrainDisplay, encode: typeof encodeTerrainPng) {
  const { grid, indexAt } = previewGrid(display)
  const storage = depressionStorage(grid)
  const { depthM, maxDepthM } = storage
  const pixels = new Uint8ClampedArray(depthM.length * 4)
  // A true zero has a separate swatch. Keep dry ground distinct from both gaps and shallow depressions.
  const minimum = depthM.reduce((min, depth) => (depth > 0 ? Math.min(depth, min) : min), maxDepthM)
  const scale = resolvePaletteScale({
    domain: [minimum, maxDepthM],
    colors: ['#97d8df', '#2679a6', '#202b69'],
    classes: 4,
    missingColor: 'transparent',
  })
  const colors = scale.colors.map(rgba)
  const dry = rgba(NO_STORAGE)
  for (const [i, depth] of depthM.entries()) {
    const bin = scale.indexForValue(depth)
    if (bin !== null) pixels.set(depth > 0 ? colors[bin] : dry, i * 4)
  }
  const readAt = (coordinate: LngLat) => 'Depth to spill · ' + storageMeasure(depthM[indexAt(coordinate)])
  return {
    ...storage,
    kind: 'storage' as const,
    readAt,
    pixels,
    legend: createScaleLegend(scale, { title: 'Depth to spill', unit: 'm' }),
    url: encode(pixels, grid.width, grid.height),
  }
}

/** Only compute extra rasters for the current view. The map and relief use the same pixels. */
export function terrainLayer(
  display: TerrainDisplay,
  surface: Surface,
  mode: Mode,
  position: PositionSettings,
  encode = encodeTerrainPng,
) {
  if (mode === 'position') return positionLayer(display, surface, position, encode)
  if (mode === 'storage') return storageLayer(display, encode)
  return mode
}

export type TerrainLayer = ReturnType<typeof terrainLayer>
export type TerrainAnalysis = Exclude<TerrainLayer, string>
