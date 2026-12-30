import { hexToRgb } from '@/lib/color'
import { IVT_UNIT, type ForecastField } from '../forecast/types'

export type FieldSettings = {
  scalar: ForecastField | 'none'
  opacity: number
  wind: 'off' | 'particles' | 'arrows' | 'barbs'
  density: number
  speed: number
  isobars: boolean
  interval: number
  centers: boolean
  extremes?: boolean
  rivers?: boolean
}

export const DEFAULT_FIELD_SETTINGS: FieldSettings = {
  scalar: 'wind',
  opacity: 0.8,
  wind: 'particles',
  density: 1,
  speed: 1,
  isobars: true,
  interval: 4,
  centers: true,
  extremes: false,
  rivers: true,
}

export const MARINE_SETTINGS: FieldSettings = {
  ...DEFAULT_FIELD_SETTINGS,
  scalar: 'none',
  isobars: false,
  centers: false,
  opacity: 0.86,
}

type Tick = { value: number; position: number }
export type FieldLegend = {
  decimals?: number
  label: string
  unit: string
  stops: (Tick & { color: string })[]
  ticks: Tick[]
  gradient: string
}

// Space the physical thresholds, not the extrema of the current frame, evenly
// across the display. This keeps light rain visible alongside storm totals,
// and preserves comparisons across levels, places and hours during playback.
export function legend(label: string, unit: string, values: number[], colors: string[]): FieldLegend {
  const stops = values.map((value, i) => ({ value, color: colors[i], position: (i * 100) / (values.length - 1) }))
  return {
    label,
    unit,
    stops,
    ticks: stops.filter((_, i) => i % 2 === 0 || i === stops.length - 1),
    gradient: `linear-gradient(to right, ${stops.map(({ color, position }) => `${color} ${position}%`).join(', ')})`,
  }
}

// 10 m horizontal wind convergence over water. Keep zero neutral and
// the same scale on all nine frames of the tropical replay.
export const convergenceLegend = legend(
  'Wind convergence',
  '×10⁻⁵ s⁻¹',
  [-20, -8, -4, -2, -1, -0.5, 0, 0.5, 1, 2, 4, 8, 20],
  [
    '#aaebff',
    '#55c6fc',
    '#239df7',
    '#2666cf',
    '#4643aa',
    '#413980a0',
    '#24344a00',
    '#8a4c7290',
    '#ba4767',
    '#ed6452',
    '#ffa33a',
    '#ffd764',
    '#fff0ab',
  ],
)

function temperature(label: string, upperAir = false) {
  return legend(
    label,
    '°C',
    [...(upperAir ? [-80, -65] : []), -50, -40, -30, -20, -10, -5, 0, 5, 10, 15, 20, 30, 45],
    [
      ...(upperAir ? ['#f29fd4', '#ab3989'] : []),
      '#30144b',
      '#44216f',
      '#7453be',
      '#4263c9',
      '#2c9bd0',
      '#51c0d9',
      '#72d8e2',
      '#39bc9b',
      '#6cc36e',
      '#c4d96c',
      '#f8c451',
      '#ef6f35',
      '#bc1c54',
    ],
  )
}

function wind(label: string) {
  return legend(
    label,
    'km/h',
    [0, 8, 15, 24, 35, 48, 65, 85, 110, 150, 200, 250, 320],
    [
      '#202659',
      '#214985',
      '#157ead',
      '#12a8b1',
      '#36c693',
      '#b3d769',
      '#f9c64c',
      '#fa7640',
      '#eb3e65',
      '#a931a1',
      '#7340b8',
      '#b568cb',
      '#f1b5ff',
    ],
  )
}

function rain(label: string) {
  return legend(
    label,
    'mm',
    [0, 0.1, 0.5, 1, 2, 4, 8, 15, 30, 50, 100, 150, 250],
    [
      '#3d82ce00',
      '#3d82ce90',
      '#2b9fee',
      '#0cc8d1',
      '#10c685',
      '#99d342',
      '#f6df47',
      '#ff9d3f',
      '#fc4148',
      '#bb1a84',
      '#8329aa',
      '#d6a3ff',
      '#ffffff',
    ],
  )
}

const legends: Record<ForecastField, FieldLegend> = {
  // The 200–250 hPa GFS fields frequently drop below −50 °C. Keep the
  // surface thresholds too so changing level does not recolour values.
  temperature: temperature('Temperature', true),
  apparent: temperature('Feels like'),
  humidity: legend(
    'Relative humidity',
    '%',
    [0, 15, 30, 45, 60, 70, 80, 90, 100],
    ['#ae4932', '#d78d42', '#d9be79', '#8bbd87', '#32b19a', '#1e9ab4', '#337dcb', '#5052b2', '#712e9d'],
  ),
  pressure: legend(
    'Sea-level pressure',
    'hPa',
    [940, 970, 990, 1000, 1010, 1015, 1020, 1030, 1040, 1050, 1060],
    [
      '#821658',
      '#cf2555',
      '#f65b52',
      '#e69949',
      '#afc287',
      '#74bfbd',
      '#3d97d6',
      '#375cba',
      '#49359c',
      '#7032a3',
      '#bc5bcc',
    ],
  ),
  pressureAnomaly: legend(
    'Pressure anomaly',
    'hPa',
    [-75, -60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60, 75],
    [
      '#291478',
      '#3332ac',
      '#2758c2',
      '#237fcc',
      '#37add2',
      '#88d3e4',
      '#e7edebbf',
      '#f5d393',
      '#f7a34c',
      '#f47438',
      '#d74635',
      '#aa2141',
      '#721a42',
    ],
  ),
  // Hold the moisture transport scale fixed across the whole storm. The
  // 250 kg/(m·s) tick is a guide to intensity, independent of band geometry.
  ivt: legend(
    'Vapour transport (IVT)',
    IVT_UNIT,
    [0, 125, 250, 375, 500, 625, 750, 875, 1000, 1125, 1250, 1375, 1500],
    [
      '#1a325280',
      '#235795',
      '#148dc5',
      '#10baba',
      '#4bd497',
      '#b8da63',
      '#ffe066',
      '#ff9a39',
      '#f34e39',
      '#d92873',
      '#9f2fa6',
      '#bb81ed',
      '#f9e4ff',
    ],
  ),
  cloud: legend(
    'Cloud cover',
    '%',
    [0, 10, 25, 40, 50, 60, 75, 90, 100],
    ['#6292b400', '#6292b439', '#709ac070', '#8daecf99', '#a1beddd5', '#b2cde3', '#c6ddee', '#daeaf3', '#ffffff'],
  ),
  wind: wind('Wind speed'),
  gust: wind('Wind gusts'),
  precipitation: rain('Precipitation'),
  rain: rain('Rainfall'),
  snow: legend(
    'Snowfall',
    'cm',
    [0, 0.1, 0.5, 1, 2, 4, 8, 15, 30, 75, 150],
    [
      '#8df9fe00',
      '#8df9fe99',
      '#3cd4f5',
      '#2889fc',
      '#645ae7',
      '#ad3bd3',
      '#f27cf4',
      '#ef50a1',
      '#ed4662',
      '#ffbded',
      '#ffffff',
    ],
  ),
  cape: legend(
    'CAPE',
    'J/kg',
    [0, 100, 250, 500, 1000, 1500, 2000, 3000, 4000],
    ['#3576b700', '#3576b7aa', '#29aacf', '#24bf92', '#b1db57', '#fdd744', '#ff873e', '#f63850', '#aa218e'],
  ),
}

// These scales open in navy, which reads as calm on a dark map but as a storm on a light one.
// Start them pale there. The thresholds and every stronger colour stay the same.
export const paleStart = (scale: FieldLegend, colors: string[]): FieldLegend => ({
  ...scale,
  ...legend(
    scale.label,
    scale.unit,
    scale.stops.map(({ value }) => value),
    scale.stops.map(({ color }, i) => colors[i] ?? color),
  ),
})
const CALM = ['#edf3f8', '#c3dcee', '#83bfdf', '#3bb0c4']
const lightLegends: Record<ForecastField, FieldLegend> = {
  ...legends,
  wind: paleStart(legends.wind, CALM),
  gust: paleStart(legends.gust, CALM),
  ivt: paleStart(legends.ivt, ['#edf3f880', '#b5d3e8', '#5fb2d8']),
}

export function fieldLegend(scalar: FieldSettings['scalar'], light = false): FieldLegend | null {
  return scalar === 'none' ? null : (light ? lightLegends : legends)[scalar]
}

// Build the small colour table once. Read packed pixels through the same
// buffer as the RGBA bytes to avoid assuming a particular byte order.
const tables = new WeakMap<FieldLegend, (value: number) => number>()
export function fieldColor(field: ForecastField, light = false): (value: number) => number {
  return legendColor((light ? lightLegends : legends)[field])
}
export function legendColor(legend: FieldLegend): (value: number) => number {
  const cached = tables.get(legend)
  if (cached) return cached
  const stops = legend.stops.map(({ color, value }) => ({
    value,
    rgb: hexToRgb(color.slice(0, 7)),
    alpha: color.length === 9 ? Number.parseInt(color.slice(7), 16) : 255,
  }))
  const last = 32768
  const min = stops[0].value
  const scale = last / (stops[stops.length - 1].value - min)
  const pixels = new Uint32Array(last + 1)
  const bytes = new Uint8ClampedArray(pixels.buffer)
  let i = 1
  for (let sample = 0; sample <= last; sample++) {
    const value = min + sample / scale
    while (i < stops.length - 1 && stops[i].value < value) i++
    const a = stops[i - 1]
    const b = stops[i]
    const fraction = (value - a.value) / (b.value - a.value)
    const from = a.alpha * (1 - fraction)
    const to = b.alpha * fraction
    const alpha = from + to
    for (let c = 0; c < 3; c++) bytes[sample * 4 + c] = alpha ? (from * a.rgb[c] + to * b.rgb[c]) / alpha : 0
    bytes[sample * 4 + 3] = alpha
  }
  const lookup = (value: number) =>
    Number.isFinite(value) ? pixels[Math.min(last, Math.max(0, Math.round((value - min) * scale)))] : 0
  tables.set(legend, lookup)
  return lookup
}
