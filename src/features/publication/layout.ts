import { tickStep } from 'd3'
import { scaleBarFor } from '@/components/ui/map-scale'
import { panelLayers, type Analysis, type MapLayer } from './analysis'
import { PAGES } from './model'
import { fitExtent } from './projection'

export const PT = 25.4 / 72
export const INK = '#182e3c'
export const MUTED = '#475e6c'
export const GRID = '#d6e0e4'
export const PAPER = '#f8fafb'

export interface Box {
  x: number
  y: number
  w: number
  h: number
}
interface TextItem extends Box {
  id: string
  text: string
  size: number
  bold: boolean
  color: string
  end: boolean
}
interface Bar extends Box {
  color: string
}
export interface Frame extends Box {
  layers: MapLayer[]
  id: string
}

// Conservative advances in em for a sans-serif face, including full-width glyphs.
// QGIS and the browser have different font fallback, so leave a little slack.
export function textWidth(text: string, pt: number, bold = false) {
  let em = 0
  for (const c of text)
    em += /[ilItfr .,:\-|'’]/.test(c)
      ? 0.36
      : /[MW@%]/.test(c)
        ? 0.99
        : /[A-Z0-9]/.test(c)
          ? 0.71
          : c.charCodeAt(0) > 0x2fff
            ? 1.08
            : 0.62
  return em * pt * PT * (bold ? 1.09 : 1)
}

export function wrap(text: string, width: number, pt: number, bold = false) {
  const lines: string[] = []
  let line = ''
  for (const part of text.trim().split(/\s+/)) {
    if (line && textWidth(line + ' ' + part, pt, bold) > width) {
      lines.push(line)
      line = ''
    }
    if (line) line += ' '
    for (const ch of part) {
      if (textWidth(line + ch, pt, bold) > width) {
        lines.push(line)
        line = ''
      }
      line += ch
    }
  }
  if (line) lines.push(line)
  return lines
}

/** One geometry in millimetres for the browser and QGIS. Coordinates of text boxes are top left. */
export function layout(a: Analysis) {
  const { options: o, result } = a
  const { width, height } = PAGES[o.page]
  const paired = o.page === 'comparison',
    narrow = o.page === 'single',
    stacked = paired || narrow
  const u = width > 200 ? 1.55 : narrow ? 0.93 : 1
  const pad = 4.5 * u
  const inside = width - 2 * pad
  const labels: TextItem[] = [],
    bars: Bar[] = [],
    frames: Frame[] = []
  const warnings = [...a.warnings]
  function label(
    id: string,
    text: string,
    x: number,
    y: number,
    w: number,
    size: number,
    bold = false,
    color = INK,
    end = false,
  ) {
    labels.push({ id, text, x, y, w, h: size * PT * 1.45, size, bold, color, end })
  }
  function lines(id: string, text: string, x: number, y: number, w: number, size: number, bold = false, color = INK) {
    for (const [i, line] of wrap(text, w, size, bold).entries()) {
      label(`${id}-${i + 1}`, line, x, y, w, size, bold, color)
      y += size * PT * 1.4
    }
    return y
  }
  const count = a.count.toLocaleString('en-US')
  const sampleSize =
    a.used === a.count ? `n=${count}` : `${a.used.toLocaleString('en-US')} measured / ${count} features`
  const upper = lines('title', o.title, pad, pad - 1, inside, (narrow ? 10.5 : 13) * u, true)
  let y =
    lines('method', `${a.caption}  ·  ${sampleSize}`, pad, upper + 0.3 * u, inside, 7.4 * u, false, MUTED) + 2.6 * u
  const noteSize = 6.4 * u
  const geographic = a.epsg === 4326
  const projection = geographic
    ? 'WGS 84  ·  EPSG:4326  ·  Grid in degrees'
    : a.epsg === 3005
      ? 'NAD83 / BC Albers  ·  EPSG:3005  ·  Grid in metres'
      : `WGS 84 / UTM ${a.epsg % 100}${a.epsg >= 32700 ? 'S' : 'N'}  ·  EPSG:${a.epsg}  ·  Grid in metres`
  const contextCredit = a.provenance.context?.credit
  const credit =
    `Source · ${o.credit}` + (contextCredit && contextCredit !== o.credit ? `  ·  Context · ${contextCredit}` : '')
  const creditWidth = narrow ? inside : inside - 64 * u
  const attribution = wrap(credit, creditWidth, noteSize)
  const footer = height - pad - (attribution.length + Number(narrow)) * noteSize * PT * 1.4
  lines('credit', credit, pad, footer, creditWidth, noteSize, false, MUTED)
  label(
    'projection',
    projection,
    narrow ? pad : width - pad - 64 * u,
    narrow ? footer + attribution.length * noteSize * PT * 1.4 : footer,
    narrow ? inside : 64 * u,
    noteSize,
    false,
    MUTED,
    !narrow,
  )
  bars.push({ x: pad, y: footer - 1.6 * u, w: inside, h: 0.17 * u, color: GRID })

  const gap = 5 * u
  const axis = 4.8 * u
  const keyWidth = stacked ? (paired ? inside - 47 * u : inside) : 55 * u
  const rows = result.key.length
  const row = (rows > 7 ? 4.65 : 5.45) * u
  const other = panelLayers(a)
    .filter((layer) => layer !== result)
    .map((layer) => ({ layer, index: 0, name: layer.name }))
  if (paired && o.method === 'idw' && a.observations && a.used < a.count) {
    other.push({ layer: a.observations, index: a.observations.key.length - 1, name: 'Missing measurement' })
  }
  const keySize = (rows > 7 ? 6.9 : 7.6) * u
  const chartTitle =
    result.kind === 'raster'
      ? o.method === 'kde'
        ? 'Positive pixels'
        : 'Valid pixels'
      : o.method === 'hex'
        ? 'Cell share'
        : o.areaShare
          ? 'Area share'
          : 'Feature share'
  const chartWidth = (paired ? 55 : narrow ? 31 : 23) * u
  const numeric = result.style.type === 'range' || result.style.type === 'size'
  const showChart =
    o.chart && rows > 1 && result.key.every((k) => textWidth(k.label, keySize) <= keyWidth - chartWidth - 9 * u)
  if (o.chart && rows > 1 && !showChart)
    warnings.push(
      numeric
        ? 'Share chart omitted to keep class boundaries legible. Use a wider legend on a side-by-side page.'
        : 'Share chart omitted to keep category names legible.',
    )
  const comparisonKey = o.design === 'clusters' ? a.observations : undefined
  const keyTitle = comparisonKey ? 'Getis–Ord Gi*' : result.style.type === 'simple' ? 'Features' : result.name
  const secondKeyWidth = comparisonKey ? 60 * u : 0
  const titleWidth = keyWidth - secondKeyWidth - (showChart ? textWidth(chartTitle, 6.7 * u, true) + 2 * u : 0)
  const keyLines = wrap(keyTitle, titleWidth, 8.5 * u, true)
  const measuredTitle = comparisonKey
    ? wrap(result.name.replace(/^Gi\* · /, ''), secondKeyWidth - 3 * u, 8.5 * u, true)
    : []
  if (measuredTitle.length > 3) throw Error('Shorten the measured value legend title.')
  const titleHeight = (Math.min(3, Math.max(1, keyLines.length, measuredTitle.length)) - 1) * 4 * u
  const legendWidth = keyWidth - secondKeyWidth - (showChart ? chartWidth + 2 * u : 0)
  const labelSpace = legendWidth - 7 * u
  const leading = keySize * PT * 1.4
  const baseHeight = 7 * u + titleHeight + row * (rows + other.length) + (!paired ? 12 * u : 0)
  // Omitting the share chart makes room for descriptive category names.
  // Reserve matching clearance in both renderers while retaining map height.
  const clearance = stacked ? 35 + axis + 3 * u + (paired ? 5 : 0) : 0
  let available = footer - 4 * u - y - baseHeight - clearance
  let extraHeight = 0
  const entries = result.key.map((entry) => {
    const text = entry.label.replace(/[\r\n\t]+/g, ' ')
    if (textWidth(text, keySize) <= labelSpace) return { ...entry, label: text }
    if (numeric)
      throw Error(
        'The exact class boundaries need more space. Try a side-by-side page, hide the chart or rescale the measurement.',
      )
    const lines = wrap(text.slice(0, 256), labelSpace, keySize)
    const added = (lines.length - 1) * leading
    if (text.length <= 256 && lines.length <= 3 && added <= available) {
      available -= added
      extraHeight += added
      return { ...entry, label: lines.join('\n') }
    }
    return { ...entry, label: fitText(text, labelSpace, keySize) }
  })
  if (new Set(entries.map((entry) => entry.label)).size !== rows)
    throw Error('Some legend labels look the same in print. Shorten or rename the categories for this layout.')
  const keyHeight = baseHeight + extraHeight
  const keyX = stacked ? pad : width - pad - keyWidth
  const bottom = footer - 4 * u
  const keyY = stacked ? bottom - keyHeight : y
  const mapWidth = paired ? (inside - gap) / 2 - axis : inside - axis - (stacked ? 0 : keyWidth + gap)
  const frameBottom = (stacked ? keyY - 3 * u : bottom) - axis
  if (paired) {
    label('panel-a', `A    ${a.observations!.name}`, pad + axis, y, mapWidth, 8.2, true)
    label(
      'panel-b',
      `B    ${{ layer: 'Styled features', graduated: 'Measured values', kde: 'Kernel density', hex: 'Hexagonal aggregation', idw: 'Interpolated surface', 'gi-star': 'Getis–Ord Gi*' }[o.method]}`,
      pad + axis * 2 + mapWidth + gap,
      y,
      mapWidth,
      8.2,
      true,
    )
    y += 5
  }
  const mapHeight = frameBottom - y
  if (mapHeight < 35 || (!stacked && keyY + keyHeight > bottom + 1))
    throw Error('Shorten the title or credit, reduce the number of classes, or choose a larger page.')
  const addFrame = (x: number, reference: boolean) =>
    frames.push({
      x,
      y,
      w: mapWidth,
      h: mapHeight,
      id: reference ? 'observations' : 'map',
      layers: panelLayers(a, reference),
    })
  if (paired) addFrame(pad + axis, true)
  addFrame(paired ? pad + axis * 2 + mapWidth + gap : pad + axis, false)
  const { extent, scale } = fitExtent(a.bounds, mapWidth, mapHeight, geographic)
  const interval = Math.min(
    geographic ? 45 : Infinity,
    Math.max(geographic ? 0.0001 : 1, tickStep(0, Math.max(mapHeight, mapWidth) * scale, 4)),
  )
  const ruler = scaleBarFor(scale, Math.min(30 * u, mapWidth * 0.4))!
  const scaleX = paired ? keyX + keyWidth + 6 * u : keyX
  const scaleY = paired ? keyY + 3 * u : bottom - 8.5 * u
  const arrowX = paired ? width - pad - 3 * u : keyX + keyWidth - 4 * u
  const legendY = keyY + 5.7 * u + titleHeight
  const chartX = keyX + keyWidth - chartWidth
  function fitText(text: string, max: number, pt: number, bold = false) {
    if (textWidth(text, pt, bold) <= max) return text
    warnings.push(`Shortened “${text.slice(0, 60)}” in the key. Check the print preview.`)
    const chars = Array.from(text.slice(0, 100))
    while (chars.length && textWidth(chars.join('') + '…', pt, bold) > max) chars.pop()
    return chars.join('') + '…'
  }
  if (keyLines.length > 3) throw Error('Shorten the measurement name or choose a wider legend on a side-by-side page.')
  keyLines.forEach((line, i) =>
    label(
      i ? `legend-title-${i + 1}` : 'legend-title',
      line,
      keyX + secondKeyWidth,
      keyY + 4 * u * i,
      titleWidth,
      8.5 * u,
      true,
    ),
  )
  const legend = {
    x: keyX + secondKeyWidth,
    y: legendY,
    w: legendWidth,
    h: rows * row + extraHeight,
    size: keySize,
    row,
    leading,
    entries,
  }
  if (comparisonKey) {
    measuredTitle.forEach((line, i) =>
      label(
        i ? `observations-key-title-${i + 1}` : 'observations-key-title',
        line,
        keyX,
        keyY + 4 * u * i,
        secondKeyWidth - 3 * u,
        8.5 * u,
        true,
      ),
    )
    if (comparisonKey.key.some((k) => textWidth(k.label, keySize) > secondKeyWidth - 10 * u))
      throw Error('Shorten the measurement values to keep the observation key legible.')
  }
  const measuredLegend = comparisonKey
    ? { ...legend, x: keyX, w: secondKeyWidth - 3 * u, entries: comparisonKey.key, h: comparisonKey.key.length * row }
    : undefined
  if (showChart) {
    label('share-title', chartTitle, chartX, keyY + 0.3 * u, chartWidth, 6.7 * u, true, MUTED, true)
    const total = result.key.reduce((sum, v) => sum + (v.areaKm2 ?? v.count), 0)
    for (const [i, entry] of result.key.entries()) {
      const share = total ? (entry.areaKm2 ?? entry.count) / total : 0
      const by = legendY + (i + 0.5) * row
      const track = { x: chartX, y: by - 0.9 * u, h: 1.8 * u, w: chartWidth - 10.5 * u }
      bars.push({ ...track, color: '#e9eef0' })
      if (share) bars.push({ ...track, w: track.w * share, color: INK })
      const pct = share > 0 && share < 0.001 ? '<0.1' : (share * 100).toFixed(1)
      label(`share-${i + 1}`, pct + '%', chartX, by - 1.75 * u, chartWidth, 6.7 * u, false, INK, true)
    }
  }
  const extra = other.map(({ layer, index, name }, i) => ({
    layer,
    index,
    name: fitText(name.replace(/[\r\n\t]+/g, ' '), keyWidth - 7 * u, keySize),
    x: keyX,
    y: legendY + (rows + i + 0.5) * row + extraHeight,
  }))
  return {
    width,
    height,
    u,
    labels,
    bars,
    frames,
    legend,
    measuredLegend,
    extra,
    extent,
    scale,
    interval,
    ruler,
    scaleX,
    scaleY,
    arrowX,
    warnings,
  }
}
export type FigureLayout = ReturnType<typeof layout>
