import { hexToRgb, numericDomain, resolveContinuousScale, rgbToHex } from '@pgmaps/geo-toolkit/scales'
import type { SceneGeometry } from '@pgmaps/geo-toolkit/visualizations/react'
import { RAMPS, type Ramp, type Range } from '../attributes'
import type { Cloud } from '../cloud'
import { plotFrame, pointProducts, surveyProducts, type SurveyRasters } from '../rasters/products'
import { reliefLight } from '../rasters/stack'
import { displayTileValue, TILE_METRICS, TILE_SIZE_M, tileValue, type TileMetric } from '../tileMetrics'
import type { TileMode } from '../viewState'
import { rgbProjection } from './rgb'
import type { Orthophoto } from '../overview/location/orthophoto'
import { imageryOffset, surveyDateInfo } from '../overview/location/imageryDates'

export type BackdropKey = keyof SurveyRasters | 'tiles' | 'rgb' | 'ground' | 'orthophoto'

/** Keep eligibility identical in the layer chooser and restored views. */
export function hasBackdrop(cloud: Cloud, key: BackdropKey, photo?: Orthophoto | null) {
  if (key === 'orthophoto') return !!photo && !!cloud.crs && cloud.ids.length > 0
  if (!cloud.ids.length) return false
  if (key === 'rgb') return cloud.rgb?.length === 3 * cloud.ids.length
  if (key === 'ground') return !cloud.local && cloud.crs === 3157 && cloud.elevation?.length === cloud.ids.length
  if (key === 'tiles') return !!cloud.tiles?.length
  return !!cloud.rasters?.[key]
}

export interface BackdropOptions {
  photo?: Orthophoto | null
  metric: TileMetric
  compare: TileMode
  ramp: Ramp
  reverse: boolean
}
export interface Backdrop {
  triangles: SceneGeometry
  /** Allocate triangle IDs only when inspecting the sheet without the points. */
  inspect: () => {
    triangles: SceneGeometry
    pick: (id: number | null) => SheetCell | null
  }
  /** Legend stops in display order. The domain is expressed in the displayed units. */
  colors: string[]
  /** The RGB projection has no scalar domain or ramp. */
  domain: Range | null
  label: string
  unit: string
  valid: number
  note: string
  caption?: string
  lower: number
  upper: number
}

export interface SheetCell {
  /** Cell centre in the same local coordinate system as the rendered triangles. */
  centre: [number, number, number]
  stepX: number
  stepY: number
  /** North-first row and west-first column, both one-based. Tiles use their own IDs. */
  location: string
  value: number | null
  rgb?: [number, number, number]
  returnId?: number
}

interface Cells {
  label: string
  unit: string
  step: number
  stepY?: number
  domain: Range | null
  difference?: boolean
  rgb?: Uint8Array
  light?: (index: number) => number
  caption?: string
  description?: string
  values: Float64Array
  valid: number
  location: (index: number) => string
  southwest: (index: number) => [number, number]
}

function gridAddress(width: number): Cells['location'] {
  return (i) => 'Row ' + (1 + Math.floor(i / width)) + ' · Column ' + (1 + (i % width))
}

function regularGrid(west: number, north: number, width: number, step: number): Cells['southwest'] {
  return (i) => [west + (i % width) * step, north - (Math.floor(i / width) + 1) * step]
}

function surveyRgb(cloud: Cloud): Cells | null {
  const grid = rgbProjection(cloud)
  if (!grid?.valid || !cloud.rgb) return null
  const { step, width, west, north, values, valid } = grid
  return {
    label: 'Survey RGB',
    unit: '',
    location: gridAddress(width),
    step,
    domain: null,
    values,
    valid,
    rgb: cloud.rgb,
    caption: 'Sample projection · ' + step + ' m cells. No orthophoto is used.',
    description:
      'Sample projection of the highest loaded RGB return in each ' +
      step +
      ' m cell. No orthophoto is used. Empty cells stay open.',
    southwest: regularGrid(west, north, width, step),
  }
}

/** RGB cells use their own north-up registration. A missing pixel leaves a hole in the scene. */
function orthophotoCells(cloud: Cloud, photo: Orthophoto): Cells | null {
  const { width, height, stepX, stepY, north, west, rgba, date } = photo
  if (
    !width ||
    !height ||
    width > 320 ||
    height > 320 ||
    rgba.length !== 4 * width * height ||
    ![stepX, stepY].every((n) => Number.isFinite(n) && n > 0)
  )
    return null
  const values = new Float64Array(width * height).fill(NaN)
  const rgb = new Uint8Array(values.length * 3)
  let valid = 0
  for (let i = 0; i < values.length; i++) {
    if (!rgba[4 * i + 3]) continue
    values[i] = i
    rgb[3 * i] = rgba[4 * i]
    rgb[3 * i + 1] = rgba[4 * i + 1]
    rgb[3 * i + 2] = rgba[4 * i + 2]
    valid++
  }
  if (!valid) return null
  const offset = imageryOffset(date, surveyDateInfo(cloud)?.date ?? null)
  const caption = [date ? 'Reported ' + date : 'Capture date unknown', offset].filter(Boolean).join(' · ')
  return {
    label: 'Local orthophoto',
    unit: '',
    location: gridAddress(width),
    step: stepX,
    stepY,
    domain: null,
    values,
    valid,
    rgb,
    caption,
    description:
      caption + '. North-up RGB preview. Pixels with coverage are opaque and fully transparent cells stay open.',
    southwest: (i) => [west + (i % width) * stepX, north - (Math.floor(i / width) + 1) * stepY],
  }
}

function coreTerrain(cloud: Cloud): Cells | null {
  // Use the inventory map's registration and reconstruction. The display plane
  // remains in height-above-ground space, independently of the colour values.
  const { frame, dtm } = pointProducts(cloud)
  if (!dtm?.domain) return null
  return {
    label: 'Ground elevation',
    unit: 'm CGVD2013',
    location: gridAddress(frame.width),
    step: 1,
    domain: dtm.domain,
    values: dtm.values,
    valid: dtm.valid,
    caption: 'Reconstructed · 1 m cells · NW hillshade',
    description: dtm.description + ' Colours show elevation in metres CGVD2013 with northwest hillshade.',
    light: (i) => reliefLight(dtm.values, i, frame.width, 1),
    southwest: regularGrid(frame.west - cloud.origin[0], frame.north - cloud.origin[1], frame.width, 1),
  }
}

function sourceRaster(cloud: Cloud, key: keyof SurveyRasters): Cells | null {
  const source = cloud.rasters?.[key]
  if (!source) return null
  const frame = plotFrame(cloud)
  const layer = surveyProducts({ [key]: source }, cloud.id, frame).layers[key]
  if (!layer?.domain || !layer.grid) return null
  const { width, resolution } = layer.grid
  // Area registration starts on the northwest outer edge. Subtract projected origins in double precision.
  const west = layer.grid.west - cloud.origin[0]
  const north = layer.grid.north - cloud.origin[1]
  return {
    label: layer.label,
    unit: 'm',
    location: gridAddress(width),
    step: resolution,
    domain: layer.domain,
    values: layer.values,
    valid: layer.valid,
    southwest: regularGrid(west, north, width, resolution),
  }
}

function sourceTiles(cloud: Cloud, { metric, compare }: BackdropOptions): Cells | null {
  const field = TILE_METRICS.find((m) => m.key === metric)
  if (!field || !cloud.tiles?.length) return null
  const pairs = cloud.detailTile ? cloud.tiles.filter((p) => p.fm.tile_id === cloud.detailTile) : cloud.tiles
  // The shared vegetation fields use the same series as TileWorkbench, independent of model choice.
  const mode = field.modelDependent ? compare : 'fm'
  const difference = mode === 'delta'
  const series = difference ? 'FM − SAT' : field.modelDependent ? mode.toUpperCase() : 'Both models'
  const values = Float64Array.from(pairs, (pair) => displayTileValue(metric, tileValue(pair, metric, mode)) ?? NaN)
  const extent = numericDomain(values)
  if (!extent) return null
  const span = Math.max(-extent[0], extent[1])
  return {
    label: field.label + ' · ' + series,
    unit: difference && field.unit === '%' ? 'pp' : field.unit,
    step: TILE_SIZE_M,
    domain: difference && span > 0 ? [-span, span] : extent,
    difference,
    values,
    location: (i) => 'Tile ' + pairs[i].fm.tile_id,
    valid: values.reduce((n, v) => n + Number(Number.isFinite(v)), 0),
    southwest(i) {
      // Structural tiles have their own origin, offset from the raster frame by fractions of a metre.
      const tile = pairs[i][mode === 'sat' ? 'sat' : 'fm']
      return [tile.tile_xmin - cloud.origin[0], tile.tile_ymin - cloud.origin[1]]
    },
  }
}

// Reduce the contrast of the reference layer so that above-ground returns retain their colours.
function muted(hex: string) {
  const [r, g, b] = hexToRgb(hex)
  return rgbToHex([r * 0.58 + 12, g * 0.58 + 18, b * 0.58 + 24])
}

const differenceRamp = ['#8c50aa', '#c193e4', '#f3eee7', '#50c9b4', '#08796c']
const corners = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 0],
  [1, 1],
  [0, 1],
] as const

/** Use the original grid index, including its gaps. Both faces of each square refer to the same
 * source cell. Point display slots are reserved even when the scene currently hides every return. */
function inspection(cells: Cells, triangles: SceneGeometry, z: number, ids: Cloud['ids'], key: BackdropKey) {
  const { values, rgb, step: stepX, stepY = stepX } = cells
  const pickIndices = new Int32Array(cells.valid * 2)
  let offset = 0
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) continue
    pickIndices[offset++] = ids.length + i
    pickIndices[offset++] = ids.length + i
  }
  function pick(id: number | null): SheetCell | null {
    if (id === null || !Number.isInteger(id)) return null
    const i = id - ids.length
    const value = values[i]
    if (!Number.isFinite(value)) return null
    const [west, south] = cells.southwest(i)
    return {
      centre: [west + stepX / 2, south + stepY / 2, z],
      stepX,
      stepY,
      location: cells.location(i),
      value: rgb ? null : value,
      rgb: rgb ? [rgb[value * 3], rgb[value * 3 + 1], rgb[value * 3 + 2]] : undefined,
      returnId: key === 'rgb' ? ids[value] : undefined,
    }
  }
  return { triangles: { ...triangles, pickIndices }, pick }
}

/** Flat data cells below the entire point cloud. Hide the sheet when looking up from underneath. */
export function buildBackdrop(cloud: Cloud, key: BackdropKey, options: BackdropOptions): Backdrop | null {
  const z = Math.fround(cloud.heightRange[0] - 0.25)
  if (!hasBackdrop(cloud, key, options.photo) || !Number.isFinite(z)) return null
  const cells =
    key === 'orthophoto'
      ? orthophotoCells(cloud, options.photo!)
      : key === 'tiles'
        ? sourceTiles(cloud, options)
        : key === 'rgb'
          ? surveyRgb(cloud)
          : key === 'ground'
            ? coreTerrain(cloud)
            : sourceRaster(cloud, key)
  if (!cells) return null
  const { domain, label, unit, valid, values, step } = cells
  const stops = domain ? (cells.difference ? differenceRamp : RAMPS[options.ramp]).map(muted) : []
  if (options.reverse) stops.reverse()
  const scale = domain && resolveContinuousScale({ domain, colors: stops })
  const positions = new Float32Array(valid * 18)
  const colors = new Uint8Array(positions.length)
  const rgb = new Uint8Array(3)
  let offset = 0
  for (let i = 0; i < values.length; i++) {
    const value = values[i]
    if (!Number.isFinite(value)) continue
    const [west, south] = cells.southwest(i)
    if (!Number.isFinite(west) || !Number.isFinite(south)) return null
    if (cells.rgb) {
      const k = 3 * value
      rgb[0] = cells.rgb[k]
      rgb[1] = cells.rgb[k + 1]
      rgb[2] = cells.rgb[k + 2]
    } else if (scale) {
      scale.writeRgb(rgb, 0, value)
      if (cells.light) {
        const factor = cells.light(i)
        for (let c = 0; c < 3; c++) rgb[c] = Math.min(255, Math.round(rgb[c] * factor))
      }
    }
    // Independent triangles keep cell edges sharp and leave literal holes at every NoData location.
    for (const [dx, dy] of corners) {
      positions[offset] = west + dx * step
      positions[offset + 1] = south + dy * (cells.stepY ?? step)
      positions[offset + 2] = z
      colors.set(rgb, offset)
      offset += 3
    }
  }
  const triangles = { positions, colors }
  return {
    triangles,
    inspect: () => inspection(cells, triangles, z, cloud.ids, key),
    colors: scale && domain[0] === domain[1] ? Array(2).fill(scale.colorForValue(domain[0])) : stops,
    domain,
    label,
    unit,
    valid,
    caption: cells.caption,
    note:
      (cells.description ?? step + ' m source cells.') +
      ' Shown flat 0.25 m below the lowest return. Point filters leave the source values unchanged.',
    lower: z,
    upper: z,
  }
}
