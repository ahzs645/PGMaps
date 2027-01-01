import { literal, quoteField } from '@/lib/styleExchange/qgis/expression'
import { rgb } from 'd3'
import type { LayerStyle } from '@/lib/layerStyle'
import type { MapLayer, Raster, Vector } from './analysis'
import { INK } from './layout'
import { markerOutline, polygonBorder, symbolSize } from './style'
import { qgisLiteral, xml } from './xml'

export const version = '3.40.6-Bratislava'
export function rgba(color: string, alpha = 1) {
  const c = rgb(color)
  return [c.r, c.g, c.b, Math.round(c.opacity * alpha * 255)].join(',')
}

export function textStyle(size: number, color = INK, bold = false, field?: string) {
  const props = field ? `fieldName="${xml(field)}" isExpression="0"` : ''
  return `<text-style fontFamily="DejaVu Sans" fontSize="${size}" fontSizeUnit="Point" fontWeight="${bold ? 75 : 50}" textColor="${rgba(color)}" textOpacity="1" allowHtml="0" ${props}>
    ${field ? '<text-buffer bufferDraw="1" bufferSize="0.45" bufferSizeUnits="MM" bufferColor="255,255,255,255"/>' : ''}</text-style>`
}

export function symbol(type: 'fill' | 'line' | 'marker', options: Record<string, number | string>, index = 0) {
  const cls = { fill: 'SimpleFill', line: 'SimpleLine', marker: 'SimpleMarker' }[type]
  const opts = Object.entries(options)
    .map(([k, v]) => `<Option name="${k}" value="${xml(v)}" type="QString"/>`)
    .join('')
  return `<symbol type="${type}" name="${index}" alpha="1" clip_to_extent="1"><layer class="${cls}" enabled="1" pass="0" locked="0"><Option type="Map">${opts}</Option></layer></symbol>`
}

// Explicit comparisons preserve PGMaps' upper-bin rule even for exact ties.
// User-supplied identifiers and values must stay inside QGIS literals.
function expression(style: LayerStyle, index: number) {
  if (style.type === 'simple') return ''
  const column = quoteField(style.column)
  if (style.type === 'categories') {
    const key = style.categories[index]?.value
    if (key === undefined) return 'ELSE'
    return `trim(to_string(${column})) = ${literal(key.replace(/\\/g, '\\\\'))}`
  }
  if (index > style.breaks.length) return 'ELSE'
  const parts = [`${column} IS NOT NULL`]
  if (index > 0) parts.push(`${column} >= ${style.breaks[index - 1]}`)
  if (index < style.breaks.length) parts.push(`${column} < ${style.breaks[index]}`)
  return parts.join(' AND ')
}

function vectorStyle(layer: MapLayer & Vector, u: number, context: boolean) {
  const rules = layer.key.map(
    (entry, index) =>
      `<rule symbol="${index}" label="${qgisLiteral(entry.label)}" filter="${xml(expression(layer.style, index))}"/>`,
  )
  const symbols = layer.key.map((entry, index) => {
    const color = rgba(entry.color)
    if (layer.geometry === 'point')
      return symbol(
        'marker',
        {
          name: 'circle',
          color,
          size: symbolSize(entry) * u,
          outline_color: rgba(markerOutline(entry.color)),
          outline_width: 0.2 * u,
          outline_style: 'solid',
        },
        index,
      )
    if (layer.geometry === 'line')
      return symbol('line', { line_color: color, line_width: symbolSize(entry, true) * u, line_style: 'solid' }, index)
    const border = polygonBorder(layer.polygonOutline)
    return symbol(
      'fill',
      {
        color: rgba(entry.color, context ? 0.13 : 1),
        style: 'solid',
        outline_color: context ? color : rgba(INK, border.opacity),
        outline_width: (context ? 0.23 : border.width) * u,
        outline_style: border.width || context ? 'solid' : 'no',
      },
      index,
    )
  })
  const renderer = `<renderer-v2 type="RuleRenderer" symbollevels="0"><rules>${rules.join('')}</rules><symbols>${symbols.join('')}</symbols></renderer-v2>`
  if (!layer.labelField) return renderer
  return (
    renderer +
    `<labeling type="simple"><settings>${textStyle(6.7 * u, INK, false, layer.labelField)}
    <placement placement="${{ point: 0, line: 2, fill: 4 }[layer.geometry]}" dist="1.4" distUnits="MM" priority="5" overlapHandling="PreventOverlap"/>
    <rendering drawLabels="1" displayAll="0"/></settings></labeling>`
  )
}

function rasterStyle(layer: MapLayer & Raster, density: boolean) {
  const { min, max, breaks } = layer.style
  // QGIS discrete stops include the upper edge and can lose a decimal
  // place on save. Place each stop in the empty gap below the next break
  // so rounding cannot move a real pixel across it. Preserve Float64 data
  // and the analytic break values in the legend and methods report.
  const stops = breaks.map(() => -Infinity)
  layer.grid.values.forEach((v, i) => {
    const k = layer.indices[i]
    if (k >= 0 && k < stops.length && v !== null) stops[k] = Math.max(stops[k], v)
  })
  const entries = layer.key.map((entry, i) => {
    let value = Math.min(Number.MAX_VALUE, max + Math.max(Math.abs(max), 1) * 1e-14)
    if (i < breaks.length) {
      const lower = Number.isFinite(stops[i]) ? stops[i] : (breaks[i - 1] ?? min)
      const upper = breaks[i]
      const between = lower / 2 + upper / 2
      value = between >= lower && between < upper ? between : lower
    }
    return `<item alpha="255" color="${entry.color}" label="${qgisLiteral(entry.label)}" value="${value}"/>`
  })
  const transparency = density
    ? '<rasterTransparency><singleValuePixelList><pixelListEntry min="0" max="0" percentTransparent="100"/></singleValuePixelList></rasterTransparency>'
    : ''
  return `<pipe><rasterrenderer type="singlebandpseudocolor" band="1" alphaBand="-1" opacity="1" classificationMin="${min}" classificationMax="${max}">
    ${transparency}<rastershader><colorrampshader minimumValue="${min}" maximumValue="${max}" classificationMode="1" clip="0" colorRampType="DISCRETE">
    ${entries.join('')}<rampLegendSettings useContinuousLegend="0"/></colorrampshader></rastershader></rasterrenderer></pipe>`
}

export function qgisStyle(layer: MapLayer, u: number, context = false, density = false) {
  return layer.kind === 'vector' ? vectorStyle(layer, u, context) : rasterStyle(layer, density)
}
