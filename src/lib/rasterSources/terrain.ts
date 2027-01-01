/**
 * A person's terrain rasters on a map: a bare earth (elevations in metres), a hillshade or a slope
 * in percent, told apart by the unit the person gave it (`values.unit`). A bare earth can be drawn
 * three ways from its own cells: its elevations in a ramp over their own shading, a hillshade, or
 * the block sheet's slope classes. The shading and the slope are the block sheet's (`hillshadeRgba`,
 * `slopeClassRgba`), done in one pass (`bareEarthRgba`, pinned to them in the tests), so the plan and
 * a printed sheet light and class the ground the same way. A hillshade or slope file is drawn in its own colours. Display only: nothing here
 * changes the cells, and the cells stay on the file's own grid. DOM and network free.
 */
import type { SheetGrid } from '@/lib/forestry/blockSheet/classedRasters'
import {
  HILLSHADE_PRESET,
  SLOPE_CLASS_OPACITY,
  SLOPE_CLASSES,
  SLOPE_STEEP_OVERLAY,
} from '@/lib/forestry/blockSheet/styles'
import { groundCellM } from './read'
import { colourCells, styleColor, hexRgb } from './style'
import type { RasterClassStyle, RasterRampStyle, RasterSource, RasterStyle } from './types'
import { windowCorners, type RasterWindow } from './window'

/** What a terrain raster holds, from its unit. */
export type TerrainKind = 'elevation' | 'hillshade' | 'slope'
/** The unit each kind is kept with. */
export const TERRAIN_UNITS: Record<TerrainKind, string> = { elevation: 'm', hillshade: 'shade', slope: '%' }
export const TERRAIN_KIND_LABELS: Record<TerrainKind, string> = {
  elevation: 'Bare earth (elevations, m)',
  hillshade: 'Hillshade (grey 1–255)',
  slope: 'Slope (%)',
}

/** The kind of a terrain source, or null for any other source. */
export function terrainKind(source: Pick<RasterSource, 'theme' | 'values'> | null | undefined): TerrainKind | null {
  if (source?.theme !== 'terrain') return null
  const unit = source.values?.unit
  return unit === 'm' ? 'elevation' : unit === '%' ? 'slope' : unit === 'shade' ? 'hillshade' : null
}

/** How a bare earth is drawn. Other terrain rasters are drawn in their own colours (`own`). */
export type TerrainLook = 'relief' | 'hillshade' | 'slope' | 'own'
export const BARE_EARTH_LOOKS: readonly TerrainLook[] = ['relief', 'hillshade', 'slope']
export const TERRAIN_LOOK_LABELS: Record<TerrainLook, string> = {
  relief: 'Shaded relief',
  hillshade: 'Hillshade',
  slope: 'Slope classes',
  own: 'Its own colours',
}

/** The look a source is drawn in: a bare earth's chosen look, anything else its own colours. */
export const terrainLookFor = (source: RasterSource | null | undefined, chosen: TerrainLook): TerrainLook =>
  terrainKind(source) === 'elevation' ? (chosen === 'own' ? 'relief' : chosen) : 'own'

/** Low to high: valley green to alpine grey, as a hypsometric tint. */
export const ELEVATION_RAMP_COLORS = ['#2f6b3f', '#7aa65a', '#d6cf86', '#c09a62', '#8a6a52', '#e8e4dc']

/** A bare earth's colours, from the range its values mostly fall in. */
export function elevationStyle(min: number, max: number): RasterRampStyle {
  const low = Math.floor(min),
    high = Math.max(low + 1, Math.ceil(max))
  return { kind: 'ramp', min: low, max: high, colors: [...ELEVATION_RAMP_COLORS] }
}

/** A hillshade file: grey from dark to light, 0 (GDAL's no data for a hillshade) left clear. */
export const HILLSHADE_FILE_STYLE: RasterRampStyle = { kind: 'ramp', min: 1, max: 255, colors: ['#000000', '#ffffff'] }

/**
 * Slope in percent in the block sheet's classes, the last split at 95 % as the sheet's overlay
 * draws it, so a slope file and a slope drawn from a bare earth read alike.
 */
export const TERRAIN_SLOPE_STYLE: RasterClassStyle = {
  kind: 'classes',
  classes: [
    ...SLOPE_CLASSES.slice(0, -1).map((c) => ({ ...c })),
    {
      min: SLOPE_CLASSES[SLOPE_CLASSES.length - 1].min,
      max: SLOPE_STEEP_OVERLAY.min,
      color: SLOPE_CLASSES[SLOPE_CLASSES.length - 1].color,
      label: `${SLOPE_CLASSES[SLOPE_CLASSES.length - 1].min} - ${SLOPE_STEEP_OVERLAY.min}`,
    },
    { min: SLOPE_STEEP_OVERLAY.min, color: SLOPE_STEEP_OVERLAY.color, label: SLOPE_STEEP_OVERLAY.label },
  ],
}

/** The style a terrain kind is added with; a bare earth's needs its range. */
export function terrainStyle(kind: TerrainKind, range: [number, number] = [0, 2000]): RasterStyle {
  return kind === 'elevation'
    ? elevationStyle(range[0], range[1])
    : kind === 'hillshade'
      ? { ...HILLSHADE_FILE_STYLE, colors: [...HILLSHADE_FILE_STYLE.colors] }
      : { kind: 'classes', classes: TERRAIN_SLOPE_STYLE.classes.map((c) => ({ ...c })) }
}

/** What the legend keys for a look: the elevation ramp, the slope classes, or nothing for a hillshade. */
export function terrainLegend(source: RasterSource, look: TerrainLook): { style: RasterStyle; unit: string } | null {
  const kind = terrainKind(source)
  if (look === 'hillshade' || kind === 'hillshade') return null
  if (look === 'slope') return { style: TERRAIN_SLOPE_STYLE, unit: '%' }
  return source.style ? { style: source.style, unit: source.values?.unit ?? '' } : null
}

/** The layer's opacity for a look: the slope classes carry the sheet's own. */
export function terrainOpacity(source: RasterSource | null | undefined, look: TerrainLook): number {
  if (look === 'slope') return 1
  if (look === 'hillshade' || terrainKind(source) === 'hillshade') return TERRAIN_HILLSHADE_OPACITY
  if (terrainKind(source) === 'slope') return SLOPE_CLASS_OPACITY
  return TERRAIN_RELIEF_OPACITY
}
/** A hillshade over imagery: enough to read the ground's form and still see the imagery. */
export const TERRAIN_HILLSHADE_OPACITY = 0.6
/** Shaded relief: mostly opaque, the imagery faint under it. */
export const TERRAIN_RELIEF_OPACITY = 0.85

/** The darkest a fully shaded slope draws a colour, as a share of it. */
export const RELIEF_AMBIENT = 0.35
/** The brightest a slope facing the sun draws a colour, as a multiple of it. */
export const RELIEF_HIGHLIGHT = 1.25

/** Grey of flat ground in the sheet's hillshade (sun 45° up): 255 × cos 45°, rounded as the hillshade rounds it. */
const FLAT_GREY = Math.round(255 * Math.cos(((90 - HILLSHADE_PRESET.altitudeDeg) * Math.PI) / 180))

/** A cell's ground size, metres, at a latitude: across for a projected grid, the mean of across and down in degrees. */
function cellGroundM(window: Pick<RasterWindow, 'epsg' | 'cell'>, lat: number) {
  const across = groundCellM(window.epsg, Math.abs(window.cell[0]), lat)
  if (window.epsg !== 4326) return across
  return Math.sqrt(across * Math.abs(window.cell[1]) * 111_320)
}

/**
 * A window's elevations as the block sheet's grid: no data as NaN, each row's cell size in metres.
 * Rows run south, as a north-up window's do.
 */
export function windowGrid(window: RasterWindow): SheetGrid {
  const n = window.width * window.height
  const values = new Float32Array(n)
  const nodata = window.nodata
  for (let i = 0; i < n; i++) {
    const v = window.data[i]
    values[i] = v === nodata || !Number.isFinite(v) ? NaN : v
  }
  const corners = windowCorners(window)
  const north = corners[0][1],
    south = corners[2][1]
  const cellSizeM = new Float64Array(window.height)
  for (let row = 0; row < window.height; row++)
    cellSizeM[row] = cellGroundM(window, north + ((south - north) * (row + 0.5)) / window.height)
  return { width: window.width, height: window.height, values, cellSizeM }
}

/** Steps in the elevation colour table: finer than a ramp's colours can show. */
const ELEVATION_STEPS = 1024

/** RGBA of elevations in a ramp, clamped to its ends so no ground is left clear; no data clear. */
function elevationTable(style: RasterRampStyle): Uint8Array {
  const table = new Uint8Array(ELEVATION_STEPS * 3)
  for (let k = 0; k < ELEVATION_STEPS; k++) {
    const color = styleColor(style, style.min + ((style.max - style.min) * k) / (ELEVATION_STEPS - 1))
    if (color) table.set(hexRgb(color), k * 3)
  }
  return table
}

export function elevationRgba(grid: SheetGrid, style: RasterRampStyle): Uint8ClampedArray<ArrayBuffer> {
  const table = elevationTable(style)
  const span = Math.max(1e-9, style.max - style.min)
  const out = new Uint8ClampedArray(grid.values.length * 4)
  for (let i = 0; i < grid.values.length; i++) {
    const v = grid.values[i]
    if (!Number.isFinite(v)) continue
    const k = Math.max(0, Math.min(ELEVATION_STEPS - 1, Math.round(((v - style.min) / span) * (ELEVATION_STEPS - 1))))
    out[i * 4] = table[k * 3]
    out[i * 4 + 1] = table[k * 3 + 1]
    out[i * 4 + 2] = table[k * 3 + 2]
    out[i * 4 + 3] = 255
  }
  return out
}

/**
 * Colours lit by the ground's own shading: flat ground keeps its colour, a slope away from the sun
 * darkens to `RELIEF_AMBIENT` of it and one facing the sun brightens up to `RELIEF_HIGHLIGHT`. A
 * cell whose shading cannot be measured (a lone cell) keeps its colour unshaded.
 */
export function shadeRgba(colours: Uint8ClampedArray, shade: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(colours.length)
  for (let i = 0; i < colours.length; i += 4) {
    if (!colours[i + 3]) continue
    const f = shade[i + 3]
      ? Math.min(RELIEF_HIGHLIGHT, RELIEF_AMBIENT + ((1 - RELIEF_AMBIENT) * shade[i]) / FLAT_GREY)
      : 1
    out[i] = colours[i] * f
    out[i + 1] = colours[i + 1] * f
    out[i + 2] = colours[i + 2] * f
    out[i + 3] = colours[i + 3]
  }
  return out
}

/**
 * A bare earth's look in one pass over the grid, with no closure or array made per cell: the same
 * gradients, shading and classes as the block sheet's `hillshadeRgba` and `slopeClassRgba` (a grey
 * level at most 1 apart, from the order of the arithmetic), about four times as fast. The plan colours
 * a 6 million cell window on the page's thread; through the sheet's functions that took 1.4–1.6 s.
 */
export function bareEarthRgba(
  grid: SheetGrid,
  look: Exclude<TerrainLook, 'own'>,
  ramp?: RasterRampStyle,
): Uint8ClampedArray<ArrayBuffer> {
  const { width, height, values, cellSizeM } = grid
  const out = new Uint8ClampedArray(width * height * 4)
  const zenith = ((90 - HILLSHADE_PRESET.altitudeDeg) * Math.PI) / 180
  const azimuth = (HILLSHADE_PRESET.azimuthDeg * Math.PI) / 180
  const cosZ = Math.cos(zenith),
    sinZ = Math.sin(zenith),
    sunEast = Math.sin(azimuth),
    sunNorth = Math.cos(azimuth),
    z = HILLSHADE_PRESET.zFactor
  // Slope classes as bounds and colours: a value above `bounds[k]` and at most `bounds[k + 1]` is class k.
  const classes = SLOPE_CLASSES
  const palette = classes.map((c) => (c.color ? classRgbaOf(c.color, SLOPE_CLASS_OPACITY) : null))
  const steep = classRgbaOf(SLOPE_STEEP_OVERLAY.color, SLOPE_STEEP_OVERLAY.opacity)
  // Elevation colours for shaded relief.
  let table: Uint8Array | null = null,
    rampMin = 0,
    rampScale = 0
  if (look === 'relief') {
    const style = ramp ?? elevationStyle(0, 2000)
    table = elevationTable(style)
    rampMin = style.min
    rampScale = (ELEVATION_STEPS - 1) / Math.max(1e-9, style.max - style.min)
  }
  for (let row = 0; row < height; row++) {
    const d = cellSizeM[row],
      across = 1 / (2 * d),
      single = 1 / d
    for (let col = 0; col < width; col++) {
      const index = row * width + col,
        value = values[index]
      if (value !== value) continue
      const o = index * 4
      const west = col > 0 ? values[index - 1] : NaN,
        east = col < width - 1 ? values[index + 1] : NaN
      const north = row > 0 ? values[index - width] : NaN,
        south = row < height - 1 ? values[index + width] : NaN
      let zx: number, zy: number
      if (east === east) zx = west === west ? (east - west) * across : (east - value) * single
      else if (west === west) zx = (value - west) * single
      else zx = NaN
      if (north === north) zy = south === south ? (north - south) * across : (north - value) * single
      else if (south === south) zy = (value - south) * single
      else zy = NaN
      const measured = zx === zx && zy === zy
      if (look === 'slope') {
        if (!measured) continue
        const percent = Math.sqrt(zx * zx + zy * zy) * 100
        let color: readonly number[] | null = null
        if (percent > SLOPE_STEEP_OVERLAY.min) color = steep
        else
          for (let k = 0; k < classes.length; k++) {
            const c = classes[k]
            if ((c.min === undefined || percent > c.min) && (c.max === undefined || percent <= c.max)) {
              color = palette[k]
              break
            }
          }
        if (color) {
          out[o] = color[0]
          out[o + 1] = color[1]
          out[o + 2] = color[2]
          out[o + 3] = color[3]
        }
        continue
      }
      let grey = -1
      if (measured) {
        const gx = zx * z,
          gy = zy * z
        // cos and sin of atan(m) are 1/√(1+m²) and m/√(1+m²); the facing term's 1/m cancels.
        const shade = (cosZ - sinZ * (gx * sunEast + gy * sunNorth)) / Math.sqrt(1 + gx * gx + gy * gy)
        grey = Math.max(0, Math.min(255, Math.round(255 * shade)))
      }
      if (look === 'hillshade') {
        if (grey < 0) continue
        out[o] = out[o + 1] = out[o + 2] = grey
        out[o + 3] = 255
        continue
      }
      const k = Math.max(0, Math.min(ELEVATION_STEPS - 1, Math.round((value - rampMin) * rampScale))) * 3
      const f = grey < 0 ? 1 : Math.min(RELIEF_HIGHLIGHT, RELIEF_AMBIENT + ((1 - RELIEF_AMBIENT) * grey) / FLAT_GREY)
      out[o] = table![k] * f
      out[o + 1] = table![k + 1] * f
      out[o + 2] = table![k + 2] * f
      out[o + 3] = 255
    }
  }
  return out
}

function classRgbaOf(color: string, opacity: number): number[] {
  return [...hexRgb(color), Math.round(opacity * 255)]
}

/**
 * A window's picture in a look: a bare earth's shaded relief, hillshade or slope classes measured on
 * the window's own cells (an overview's, zoomed out, which reads gentler than the 1 m ground), or a
 * source's own colours.
 */
export function terrainRgba(
  window: RasterWindow,
  source: RasterSource,
  look: TerrainLook,
  style: RasterStyle,
): Uint8ClampedArray<ArrayBuffer> {
  if (look === 'own' || terrainKind(source) !== 'elevation') {
    const size = source.values?.type === 'uint8' ? 256 : 65_536
    return colourCells(window.data, style, source.values, { size, nodata: window.nodata })
  }
  return bareEarthRgba(windowGrid(window), look, style.kind === 'ramp' ? style : undefined)
}

/** The ground size of a window's cells, metres, at its middle: what a slope or shading was measured on. */
export function windowCellM(window: Pick<RasterWindow, 'epsg' | 'cell' | 'corner' | 'width' | 'height'>) {
  const corners = windowCorners(window)
  return cellGroundM(window, (corners[0][1] + corners[2][1]) / 2)
}
