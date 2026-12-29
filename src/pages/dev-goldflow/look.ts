/** Colours, words and numbers the panes share. */
import type { Study } from '@/lib/goldflow/study'

/** In the order of `STATES` in `transport.ts`. */
export const STATE_LOOK = [
  { label: 'Not let go yet', color: '#cbd5e1' },
  { label: 'Carried in the water', color: '#38bdf8' },
  { label: 'Moving along the bed', color: '#2563eb' },
  { label: 'Resting on the bed', color: '#d97706' },
  { label: 'Held in a trap', color: '#be123c' },
  { label: 'Gone downstream', color: '#64748b' },
] as const
/** In the order of `RESTS` in `storage.ts`. */
export const REST_LOOK = [
  { label: 'Not let go yet', color: '#cbd5e1' },
  { label: 'Moving', color: '#2563eb' },
  { label: 'On the bed', color: '#d97706' },
  { label: 'Under gravel', color: '#7c2d12' },
  { label: 'In a rock crack', color: '#be123c' },
  { label: 'Gone downstream', color: '#64748b' },
] as const
export const STAYED = '#15803d'
export const ARRIVED = '#0ea5e9'
export const SCENARIO_COLORS = ['#0ea5e9', '#6366f1', '#d946ef', '#e11d48', '#f59e0b', '#14b8a6']

/** Light to dark, for counts on the map and in the charts. */
export const RAMP = ['#fde68a', '#fbbf24', '#d97706', '#9a3412', '#4c0519'] as const
export const NONE = '#94a3b8'
export function rampColor(share: number): string {
  return share > 0 ? RAMP[Math.min(RAMP.length - 1, Math.floor(share * RAMP.length))] : NONE
}
export const SURVEY_RAMP = ['#2c7bb6', '#abd9e9', '#ffffbf', '#fdae61', '#d7191c'] as const

const numbers = [0, 1, 2, 3].map((digits) => new Intl.NumberFormat('en-CA', { maximumFractionDigits: digits }))
export const digits = (value: number, places = 0) => numbers[places].format(value)
export const percent = (share: number, places = 1) => `${digits(share * 100, places)}%`
export const flowText = (discharge: number) => `${digits(discharge, 2)} m³/s`
export const sizeText = (metres: number) => `${digits(metres * 1000, 2)} mm`
export function timeText(seconds: number): string {
  const whole = Math.round(seconds)
  const part = (value: number) => String(value).padStart(2, '0')
  const [hours, minutes] = [Math.floor(whole / 3600), Math.floor((whole % 3600) / 60)]
  return hours ? `${hours}:${part(minutes)}:${part(whole % 60)}` : `${minutes}:${part(whole % 60)}`
}

export const AXIS_INK = {
  text: 'hsl(var(--muted-foreground))',
  grid: 'hsl(var(--border))',
  halo: 'hsl(var(--card))',
  fontSize: 11,
}
/** The same for graph-kit's `Timeline`. */
export const AXIS = { stroke: 'hsl(var(--muted-foreground))', fontFamily: 'inherit' }
export const FIELD = 'h-8 rounded-md border bg-background px-2 text-xs'

/** Study metres to longitude and latitude by a plane through its middle: under 0.1 m out over a few kilometres. */
export function flatPlace({ network, toLonLat }: Study) {
  const { reaches } = network
  const middle = reaches[reaches.length >> 1]
  const [x, y] = [middle.x0, middle.y0]
  const [lon, lat] = toLonLat(x, y)
  const east = toLonLat(x + 100, y)
  const north = toLonLat(x, y + 100)
  const [a, b] = [(east[0] - lon) / 100, (east[1] - lat) / 100]
  const [c, d] = [(north[0] - lon) / 100, (north[1] - lat) / 100]
  return (px: number, py: number): [number, number] => [
    lon + (px - x) * a + (py - y) * c,
    lat + (px - x) * b + (py - y) * d,
  ]
}
export const pointFeatures = (
  points: readonly { place: [number, number]; properties: Record<string, unknown> }[],
): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: points.map(({ place, properties }) => ({
    type: 'Feature',
    properties,
    geometry: { type: 'Point', coordinates: place },
  })),
})
/** Ticks at round numbers across a range. */
export function roundTicks(from: number, to: number, most: number): number[] {
  const rough = (to - from) / Math.max(1, most)
  if (!(rough > 0)) return [from]
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((each) => each * power).find((each) => each >= rough)!
  const ticks: number[] = []
  for (let tick = Math.ceil(from / step) * step; tick <= to + step * 1e-6; tick += step)
    ticks.push(Number(tick.toPrecision(12)))
  return ticks
}
