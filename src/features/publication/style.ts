import { bisectRight, schemeRdBu, lab, interpolateLab, color, scaleLinear } from 'd3'
import { attributeCategory } from '@/lib/featureAttributes'
import {
  buildRangeStyle,
  legendEntries,
  MISSING_COLOR,
  RAMPS,
  type LayerStyle,
  type LegendEntry,
} from '@/lib/layerStyle'
import type { FigureOptions } from './model'

export type ClassStyle = Extract<LayerStyle, { type: 'range' }>
export type KeyEntry = LegendEntry & { count: number; areaKm2?: number }
export type KeyFormat = 'automatic' | 'manual' | 'hotspot'
// Swatches sampled from the cited studies. Only the chosen classes carry over to new data.
const palettes = {
  susceptibility: ['#53b525', '#bee427', '#ffb523', '#fe2627'],
  cells: [
    '#def5e5',
    '#afe4c1',
    '#6ed3ad',
    '#44bcad',
    '#36a2ab',
    '#3488a6',
    '#366ea0',
    '#3d5296',
    '#403a76',
    '#36274d',
    '#231527',
    '#0b0405',
  ],
  density: ['#fff0a8', '#fecf6b', '#fd9b42', '#fc502a', '#d30f20'],
  clusters: ['#bde8ff', '#00c5ff', '#005ce6', '#ffd27e', '#ff5400', '#730000'],
}
function resample(palette: readonly string[], count: number) {
  if (palette.length === count) return [...palette]
  const ramp = scaleLinear<string>()
    .domain(palette.map((_, i) => i / (palette.length - 1)))
    .range(palette)
    .interpolate(interpolateLab)
  return Array.from({ length: count }, (_, i) => color(ramp(count === 1 ? 0.5 : i / (count - 1)))!.formatHex())
}

export function graduated(column: string, values: number[], options: FigureOptions): ClassStyle {
  if (values.some((v) => !Number.isFinite(v))) throw Error('Rescale non-finite values before classifying.')
  const result = buildRangeStyle(column, values, options)
  if (result?.type !== 'range') throw Error('No finite measurements remain after filtering.')
  const palette = Object.prototype.hasOwnProperty.call(palettes, options.design)
    ? palettes[options.design as keyof typeof palettes]
    : undefined
  if (options.breaks.length) {
    if (options.breaks[0] <= result.min || options.breaks[options.breaks.length - 1] > result.max)
      throw Error('Class breaks must be above the minimum and no higher than the maximum.')
    return {
      ...result,
      breaks: options.breaks,
      colors: resample(palette ?? RAMPS[options.ramp].colors, options.breaks.length + 1),
    }
  }
  if (palette) result.colors = resample(palette, result.breaks.length + 1)
  if (result.min !== result.max && !result.breaks.length)
    throw Error('Ties leave no interior quantile breaks. Choose equal intervals.')
  if (result.breaks.some((v, i) => !Number.isFinite(v) || v <= (result.breaks[i - 1] ?? result.min) || v >= result.max))
    throw Error(
      'The measurements are too close together or too large for distinct class breaks. Rescale them or use fewer classes.',
    )
  return result
}

export function hotspotStyle(column: string, show90 = false): ClassStyle {
  return {
    type: 'range',
    column,
    min: -3,
    max: 3,
    classification: 'equal-interval',
    ramp: 'blues',
    breaks: [
      -2.5758293035489,
      -1.959963984540054,
      ...(show90 ? [-1.64485362695147, 1.64485362695147] : []),
      1.959963984540054,
      2.5758293035489,
    ],
    colors: show90
      ? ['#005ce6', '#00a9e6', '#00e6a9', '#ffffff', '#ffd27e', '#e69700', '#a80000']
      : [...schemeRdBu[5]].reverse(),
  }
}

export function classIndex(style: LayerStyle, feature: GeoJSON.Feature) {
  if (style.type === 'simple') return 0
  const value = feature.properties?.[style.column]
  if (style.type === 'categories') {
    const key = attributeCategory(value)
    const index = style.categories.findIndex((c) => c.value === key)
    return index < 0 ? style.categories.length : index
  }
  return typeof value === 'number' && Number.isFinite(value)
    ? bisectRight(style.breaks, value)
    : style.breaks.length + 1
}

/** Avoid printing two different break values with the same label. Exact breaks travel in the data and style. */
function formatBreaks({ min, max, breaks }: { min: number; max: number; breaks: number[] }) {
  if (min === max) return String
  const edges = [min, ...breaks, max]
  // Keep common fixed-width boundaries exact (e.g. 24.92 °C). Preserve
  // further precision when neighbouring classes would share the same label.
  let digits = 4
  const format = (v: number) => Number(v.toPrecision(digits)).toString()
  while (digits < 17 && new Set(edges.map(format)).size < edges.length) digits++
  return format
}

export function hasRoundedBreaks(style: LayerStyle) {
  if (style.type !== 'range' && style.type !== 'size') return false
  const format = formatBreaks(style)
  return style.breaks.some((v) => Math.abs(Number(format(v)) - v) > 1e-12 * Math.abs(v))
}

export function makeKey(style: LayerStyle, name: string, indices: number[], format: KeyFormat = 'automatic') {
  const entries: LegendEntry[] =
    style.type === 'simple'
      ? [{ key: 'primary', label: name, color: style.color }]
      : legendEntries(style, style.type === 'categories' || format === 'manual' ? String : formatBreaks(style))
  const hot = format === 'hotspot'
  if (hot) {
    const labels =
      entries.length === 7
        ? ['Cold · 99%', 'Cold · 95%', 'Cold · 90%', 'Not significant', 'Hot · 90%', 'Hot · 95%', 'Hot · 99%']
        : ['Cold · 99%', 'Cold · 95%', 'Not significant', 'Hot · 95%', 'Hot · 99%']
    entries.forEach((v, i) => (v.label = labels[i]))
  }
  if (entries.length > 12) throw Error('Use twelve or fewer legend classes or choose graduated colours.')
  if (indices.includes(entries.length))
    entries.push({ key: 'missing', label: hot ? 'No comparison' : 'No data', color: MISSING_COLOR })
  const key: KeyEntry[] = entries.map((entry) => ({ ...entry, count: 0 }))
  for (const index of indices) key[index].count++
  return key
}

/** Keep sub-millimetre edges from obscuring narrow polygon strips on paper. */
export function polygonBorder(outline: FigureOptions['polygonOutline'] = 'standard') {
  if (outline === 'none') return { width: 0, opacity: 0 }
  if (outline === 'fine') return { width: 0.035, opacity: 0.4 }
  return { width: 0.11, opacity: 1 }
}

export function symbolSize(entry: LegendEntry, line = false) {
  return entry.size === undefined
    ? line
      ? 0.4
      : 1.9
    : Math.max(line ? 0.15 : 1, Math.min(line ? 1.5 : 4, entry.size * (line ? 0.18 : 0.3)))
}

export function markerOutline(color: string) {
  return lab(color).l > 75 ? '#506776' : '#ffffff'
}
