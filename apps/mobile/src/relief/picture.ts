/**
 * Turns any grid of heights into a relief picture: measured with the toolkit's relief maths,
 * stretched to the ground in it, coloured, written as a PNG, with the legend that reads it.
 * MapLibre React Native has no tile protocol to compute into, so the picture is placed on the map
 * by its corners. No DOM, React Native or network access.
 */
import {
  reliefReach,
  reliefRgba,
  reliefStretch,
  reliefValues,
  reliefViewInfo,
  type ReliefLook,
  type ReliefSettings,
  type ReliefValues,
} from '@pgmaps/geo-toolkit/terrain/relief'
import { lookInUse, takeRange, type ReliefLensState } from '@/features/relief-lens/reliefLensState'
import { encodePng } from '@/lib/offlinePacks/png'
import { reliefChoice } from './choices'

export type Quad = [[number, number], [number, number], [number, number], [number, number]]
export interface ReliefGrid {
  width: number
  height: number
  /** Metres a cell covers on the ground. */
  cellSizeMeters: number
  /** Row by row from the top edge; NaN where there is no ground. */
  elevations: Float32Array
  /** Longitude and latitude of the outer corners: top left, top right, bottom right, bottom left. */
  coordinates: Quad
  /** Degrees clockwise from north that the grid's top edge faces. Projected grids are rarely north up. */
  north?: number
}

/** Cells measured between two turns of the JavaScript thread, so the map stays under the finger. */
const CELLS_A_TURN = 24_000
const turn = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/**
 * One view of the whole grid, measured in strips of rows. Each strip is given the ground its view
 * looks at beyond it, so the strips join without a line.
 */
export async function measureRelief(
  grid: ReliefGrid,
  settings: ReliefSettings,
  signal: AbortSignal,
): Promise<ReliefValues> {
  const { width, height, cellSizeMeters, elevations, north = 0 } = grid
  // Light and facing are given from north; the maths counts from the grid's top edge.
  const onGrid = { ...settings, sunAzimuth: (((settings.sunAzimuth - north) % 360) + 360) % 360 }
  const reach = reliefReach(onGrid, cellSizeMeters, 'light')
  // A view that looks far reads its padding again in every strip: take taller strips.
  const rows = Math.max(Math.ceil(CELLS_A_TURN / width), reach)
  const whole: ReliefValues = { view: settings.view, width, height, value: new Float32Array(width * height) }
  for (let row = 0; row < height; row += rows) {
    if (row) await turn()
    if (signal.aborted) throw Error('Cancelled')
    const count = Math.min(rows, height - row)
    const top = Math.max(0, row - reach),
      bottom = Math.min(height, row + count + reach)
    const strip = reliefValues(
      { width, height: bottom - top, cellSizeMeters, elevations: elevations.subarray(top * width, bottom * width) },
      onGrid,
      { crop: { col: 0, row: row - top, width, height: count }, quality: 'light' },
    )
    for (const name of ['value', 'slope', 'shade', 'facing', 'channels'] as const) {
      const part = strip[name]
      if (!part) continue
      const all = (whole[name] ??= new Float32Array((part.length / (width * count)) * width * height))
      all.set(part, (part.length / count) * row)
    }
  }
  if (whole.facing)
    for (let i = 0; i < whole.facing.length; i++) whole.facing[i] = (whole.facing[i] + north + 360) % 360
  return whole
}

export interface ReliefEntry {
  label: string
  color: string
}

/**
 * The colours in words, low to high. Each swatch is coloured by the same function as the picture,
 * so the two cannot drift apart.
 */
export function reliefLegend(settings: ReliefSettings, look: ReliefLook, cell: number): ReliefEntry[] {
  const { view, exaggeration } = settings
  const { unit, diverging, ...info } = reliefViewInfo(view)
  const ends = reliefChoice(view, cell)?.ends ?? info.ends
  const [low, high] = look.range
  const paint = (parts: Partial<ReliefValues>, height = Infinity) => {
    const value = parts.value ?? Float32Array.of(high)
    const [r, g, b] = reliefRgba({ view, width: 1, height: 1, ...parts, value }, look, [height])
    return '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')
  }
  const at = (value: number) => Float32Array.of(value)
  const number = (value: number) => {
    // Slope is drawn from exaggerated heights; the legend gives the angle on the ground.
    if (view === 'slope')
      return (
        ' · ' +
        Math.round(
          (Math.atan(Math.tan(Math.min(89, Math.max(0, value)) * (Math.PI / 180)) / exaggeration) * 180) / Math.PI,
        ) +
        '°'
      )
    if (unit !== 'm') return ''
    const metres = Math.abs(value)
    return ' · ' + (metres < 10 ? metres.toFixed(metres < 1 ? 2 : 1) : Math.round(metres)) + ' m or more'
  }
  const water =
    look.waterLevel == null
      ? []
      : [
          {
            label: 'Below ' + look.waterLevel.toFixed(1) + ' m · a level surface, not a flood forecast',
            color: paint(
              { value: at((low + high) / 2), slope: at(0), shade: at(1), facing: at(0), channels: undefined },
              look.waterLevel - 3,
            ),
          },
        ]
  const entries = (() => {
    switch (view) {
      case 'aspect':
        return (['north', 'east', 'south', 'west'] as const)
          .map((side, i) => ({
            label: 'Faces ' + side,
            color: paint({ value: at(high), facing: at(i * 90), shade: at(1) }),
          }))
          .concat({ label: ends[0], color: paint({ value: at(low), facing: at(0), shade: at(1) }) })
      case 'red-relief':
        return [
          { label: ends[0], color: paint({ value: at(low), slope: at(0) }) },
          { label: ends[1], color: paint({ value: at(high), slope: at(0) }) },
          { label: 'Steep', color: paint({ value: at(high), slope: at(40) }) },
        ]
      case 'topographic-position':
        if (settings.positionScale === 'colours')
          return ['50 to 500 m', '5 to 50 m', '1 to 5 m'].map((size, i) => ({
            label: 'Stands out over ' + size,
            color: paint({ channels: Float32Array.of(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0) }),
          }))
    }
    const shade = view === 'shaded-relief' ? { shade: at(1) } : {}
    return [
      { label: ends[0] + number(low), color: paint({ value: at(low), ...shade }) },
      ...(diverging && unit === 'm'
        ? [{ label: 'Level with its surroundings', color: paint({ value: at(0), ...shade }) }]
        : []),
      { label: ends[1] + number(high), color: paint({ value: at(high), ...shade }) },
    ]
  })()
  return [...entries, ...water]
}

export interface ReliefPicture {
  png: Uint8Array
  legend: ReliefEntry[]
  /** Values at the two ends of the colours, in the view's unit. */
  range: readonly [low: number, high: number]
}

/** Colours what was measured, stretched to this ground: 2% of it beyond either end of the colours. */
export function paintRelief(grid: ReliefGrid, state: ReliefLensState, values: ReliefValues): ReliefPicture {
  // A stretch kept from other ground would be this picture's contrast at random.
  const measured = reliefStretch(values)
  const fresh = { ...state, ranges: {} }
  const look = lookInUse(measured ? takeRange(fresh, values.view, measured) : fresh)
  return {
    png: encodePng(reliefRgba(values, look, grid.elevations), grid.width, grid.height),
    legend: reliefLegend(state.settings, look, grid.cellSizeMeters),
    range: look.range,
  }
}

export const reliefPicture = async (grid: ReliefGrid, state: ReliefLensState, signal: AbortSignal) =>
  paintRelief(grid, state, await measureRelief(grid, state.settings, signal))
