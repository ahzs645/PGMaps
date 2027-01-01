import { geoClipRectangle, geoPath, geoTransform } from 'd3'
import { scaleBarFor } from '@/components/ui/map-scale'
import type { Analysis, MapLayer, Vector } from '../analysis'
import { PT, textWidth } from '../layout'
import { imageData } from '../svg'
import { xml } from '../xml'
import { box, canvas, dot, geographicPath, num, path, polygonMarks, projected, word, type XYTransform } from './art'
import { polygonPaths } from './polygonPaths'

/** Optional, local paper-replication inputs. The standard app always fits the filtered extent. */
export interface AtlasReference {
  project: XYTransform
  metresPerUnit?: number
  land?: GeoJSON.FeatureCollection
  grid?: GeoJSON.FeatureCollection
  labels?: Array<{ x: number; y: number; text: string }>
  description: string
}
function caption(a: Analysis) {
  return a.result.name + ' · ' + a.result.key.map((d) => d.label + ' ' + d.color).join(', ') + '.'
}

type Frame = ReturnType<typeof projected>

/** Clip the geography itself. QGIS's SVG Tiny renderer cannot reliably apply SVG clipPath. */
function contextMarks(a: Analysis, frame: Frame, width: number, height: number) {
  const layer = a.context
  if (!layer) return ''
  const { design } = a.options
  const isLine = layer.geometry === 'line'
  const isDensity = design === 'density'
  const chunky = layer.features.length > 1500
  const stroke = isLine && isDensity ? '#4682b4' : '#333'
  const weight = (design === 'clusters' ? 0.85 : isLine && isDensity ? 6 : 2) * (chunky ? 0.5 : 1)
  const clip = geoClipRectangle(0, 0, width, height)
  const transform = geoTransform({
    point(lon, lat) {
      this.stream.point(...frame.point(lon, lat))
    },
  })
  const draw = geoPath({ stream: (output) => transform.stream(clip(output)) })
  const marks: string[] = []
  const edge = (coords: GeoJSON.Position[]) => {
    // Keep individual line paths below Qt's per-path element ceiling.
    for (let i = 0; i < coords.length - 1; i += 8000) {
      const d = draw({ type: 'LineString', coordinates: coords.slice(i, i + 8001) })
      if (d) marks.push(path(d, stroke, weight, 'none', 'stroke-linejoin="round"'))
    }
  }
  const size = design === 'clusters' ? 2.8 : 6
  for (const { geometry: g } of layer.features) {
    if (g.type === 'Point' || g.type === 'MultiPoint') {
      for (const [lon, lat] of g.type === 'Point' ? [g.coordinates] : g.coordinates) {
        const [x, y] = frame.point(lon, lat)
        if (x < size || y < size || x > width - size || y > height - size) continue
        marks.push(box(x - size, y - size, 2 * size, 2 * size, 'white', stroke, size / 3))
      }
    } else if (g.type === 'LineString') edge(g.coordinates)
    else if (g.type === 'MultiLineString') g.coordinates.forEach(edge)
    else if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
      // Clip fill and stroke separately. Never invent a coastline on a clipped map edge.
      for (const rings of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
        const d = !isDensity && draw({ type: 'Polygon', coordinates: rings })
        if (d) marks.push(path(d, 'none', 0, design === 'cells' ? '#b0aaa0' : '#e4e4e4'))
        rings.forEach(edge)
      }
    }
  }
  return `<g data-layer="context">${marks.join('')}</g>`
}

function contextNote(a: Analysis) {
  if (!a.context) return ''
  const style = { point: 'Square markers', line: 'Lines', fill: 'Polygon outlines' }[a.context.geometry]
  return ` ${style} show ${a.context.name}.`
}

export function cells(a: Analysis, reference?: AtlasReference) {
  const w = 1900,
    h = 1757
  if (a.result.kind !== 'vector' || a.result.geometry !== 'fill')
    throw Error('Supply a polygon grid or aggregate observation sites.')
  const frame = projected(a, w, h)
  const draw = reference ? geographicPath(reference.project) : frame.draw
  const parts: string[] = []
  if (reference) {
    for (const f of reference.land?.features ?? []) parts.push(path(draw(f.geometry) ?? '', '#141414', 1.6, '#b0aaa0'))
    for (const f of reference.grid?.features ?? []) parts.push(path(draw(f.geometry) ?? '', '#666', 0.43))
  } else if (a.context?.geometry === 'fill') parts.push(contextMarks(a, frame, w, h))
  const weight = reference ? 1.65 : Math.min(1.65, 95 / Math.sqrt(a.result.features.length))
  parts.push(polygonMarks(a.result, draw, '#141414', num(weight)))
  if (!reference && a.context?.geometry !== 'fill') parts.push(contextMarks(a, frame, w, h))
  for (const { text, x, y } of reference?.labels ?? [])
    parts.push(
      word(
        x / 0.89,
        y,
        text,
        29.5,
        'middle',
        true,
        'transform="scale(.89 1)" fill="#292929" paint-order="stroke" stroke="#fff" stroke-width="4"',
      ),
    )
  return canvas(
    'cells',
    a.options.title,
    a.options.credit,
    (reference?.description ?? `${a.caption}. EPSG:${a.epsg}.${contextNote(a)}`) + ' ' + caption(a),
    160.87,
    w,
    h,
    parts.join(''),
  )
}

function advance(s: string, size: number) {
  // Lowercase m and w are wider than the conservative average letter in the print layout.
  return textWidth(s.replace(/[mw]/g, 'M'), size / PT)
}

function wrap(label: string, size: number, width: number) {
  const lines: string[] = []
  for (const block of label.trim().split(/\n+/)) {
    let line = ''
    for (const part of block.split(/\s+/)) {
      if (line && advance(line + ' ' + part, size) > width) {
        lines.push(line)
        line = ''
      }
      if (line) line += ' '
      for (const c of part) {
        if (line && advance(line + c, size) > width) {
          lines.push(line)
          line = ''
        }
        line += c
      }
    }
    if (line) lines.push(line)
  }
  return lines
}

function heading(text: string, size: number, width: number, maxLines: number) {
  let lines = wrap(text, size, width)
  if (lines.length > maxLines) lines = wrap(text.replace(/\s+/g, ' '), size, width)
  if (lines.length <= maxLines) return lines
  // A field identifier can be thousands of characters. The caption keeps it in full.
  const end = Array.from(lines[maxLines - 1])
  while (end.length && advance(end.join('') + '…', size) > width) end.pop()
  return [...lines.slice(0, maxLines - 1), end.join('') + '…']
}

const width = 1837,
  height = 1428

/** Keep the original corner placements only for its calibrated extent. For other
 * sources allocate an independent legend column, a heading row and a scale row. */
function densityLayout(a: Analysis, reference?: AtlasReference) {
  const { name, key } = a.result
  if (reference) {
    // Match the paper's condensed text metrics while retaining the embedded print font.
    const parts = ['<g transform="scale(.87 1)">']
    a.options.title.split('\n').forEach((line, i) => parts.push(word(32.5 / 0.87, 81.9 + 66 * i, line, 46.3, 'start')))
    parts.push('</g>', word(1570 / 0.92, 1224, name, 31, 'start', false, 'transform="scale(.92 1)"'))
    key.forEach((k, i) =>
      parts.push(
        box(1573, 1242 + 29.4 * i, 29, 29.6, k.color, 'none'),
        word(1609 / 0.92, 1265.6 + 29.4 * i, k.label, 23.5, 'start', false, 'transform="scale(.92 1)"'),
      ),
    )
    return { titleAndKey: parts.join(''), w: width, h: height, x: 0, y: 0 }
  }
  const title = heading(a.options.title, 44, width - 84, 4)
  const parts = title.map((line, i) => word(38, 68 + i * 55, line, 44, 'start'))
  const top = 36 + title.length * 55
  const column = Math.min(720, Math.max(296, advance(name, 32), ...key.map((k) => advance(k.label, 26) + 51)))
  const lx = width - column - 35
  const head = heading(name, 32, column, 3)
  for (let size = 26; size >= 18; size--) {
    const step = size * 1.2
    const items = key.map((k) => wrap(k.label, size, column - 48))
    const rows = items.map((lines) => Math.max(1, lines.length) * step + 4)
    const total = rows.reduce((sum, h) => sum + h, 0) + head.length * 39 + 20
    let y = height - 36 - total
    if (y < top) continue
    for (const line of head) {
      parts.push(word(lx, y + 32, line, 32, 'start'))
      y += 39
    }
    y += 20
    for (const [i, lines] of items.entries()) {
      parts.push(box(lx, y, step, rows[i], key[i].color, 'none'))
      lines.forEach((line, j) => parts.push(word(lx + 43, y + (j + 0.8) * step + 2, line, size, 'start')))
      y += rows[i]
    }
    return { titleAndKey: parts.join(''), w: num(lx - 72), h: height - top - 204, x: 30, y: top }
  }
  throw Error('Use shorter labels or fewer classes for the density key.')
}

function scaleMarks(scale: number, reference: boolean) {
  const ruler = scaleBarFor(scale, 690)
  if (!ruler) throw Error('Check the map scale. Choose a non-empty study area.')
  const { meters, pixels } = ruler
  const [unit, factor] =
    meters >= 1000
      ? (['km', 1000] as const)
      : meters >= 1
        ? (['m', 1] as const)
        : meters >= 0.01
          ? (['cm', 0.01] as const)
          : meters >= 0.001
            ? (['mm', 0.001] as const)
            : (['µm', 0.000001] as const)
  const labelY = reference ? 1382 : 1394
  const length = pixels / 4
  const parts = [
    word(82, 1259, 'N', 27),
    path('M82 1265L68 1334L82 1320L96 1334Z', 'black', 2, 'white', 'stroke-linejoin="round"'),
    path('M82 1265L82 1320L96 1334Z', 'none', 0, 'black'),
  ]
  for (let i = 0; i <= 4; i++) {
    const x = 39 + i * length
    if (i < 4) parts.push(box(x, 1354.5, length, 10.5, i % 2 ? 'black' : 'white', 'black', 2))
    parts.push(word(x, labelY, String(+((meters * i) / (factor * 4)).toPrecision(4)), reference ? 18 : 22))
  }
  parts.push(word(39 + pixels + (reference ? 31 : 50), labelY, unit, reference ? 18 : 22))
  return { svg: parts.join(''), meters }
}

export function density(a: Analysis, reference?: AtlasReference) {
  const layer = a.result
  const { titleAndKey, w, h, x, y } = densityLayout(a, reference)
  const frame = projected(a, w, h)
  const project = reference?.project ?? frame.point
  const body = [box(0, 0, width, height, '#d9d9d9', 'none'), `<g transform="translate(${x} ${y})">`]
  if (layer.kind === 'raster') {
    const g = layer.grid
    body.push(
      `<image x="${num(frame.x(g.originX))}" y="${num(frame.y(g.originY))}" width="${num((g.width * g.cellSize) / frame.scale)}" height="${num((g.height * g.cellSize) / frame.scale)}" preserveAspectRatio="none" image-rendering="pixelated" xlink:href="${imageData(layer)}"/>`,
    )
  } else {
    for (const [i, f] of layer.features.entries()) {
      const fill = layer.key[layer.indices[i]].color
      for (const d of polygonPaths(f.geometry, project))
        body.push(path(d, reference ? 'none' : fill, reference ? 0 : 0.8, fill))
    }
  }
  if (reference) {
    const draw = geographicPath(reference.project)
    for (const f of a.context?.features ?? []) {
      const water = f.properties?.kind === 'river'
      body.push(
        path(
          draw(f.geometry) ?? '',
          water ? '#4682b4' : '#333',
          water ? 8.75 : 2.1875,
          'none',
          water ? 'stroke-linejoin="round"' : 'stroke-linejoin="round" stroke-linecap="round"',
        ),
      )
    }
  } else body.push(contextMarks(a, frame, w, h))
  const ruler = scaleMarks(reference?.metresPerUnit ?? frame.scale, !!reference)
  body.push('</g>', titleAndKey, ruler.svg, box(0, 0, width, height, 'none', '#1e1e1e', 2.4))
  return canvas(
    'density',
    a.options.title,
    a.options.credit,
    `${reference?.description ?? `${a.caption}. Grid north and distances in EPSG:${a.epsg}.${contextNote(a)}`} ${caption(a)}`,
    155.575,
    width,
    height,
    body.join(''),
    { scaleBarMetres: ruler.meters },
  )
}

function clusterLegend(layer: MapLayer, title: string, column: number) {
  const header = heading(title, 15, column - 32, 4)
  const rows = layer.key.map((k) => wrap(k.label, 13, column - 60))
  const heights = rows.map((lines) => Math.max(21, lines.length * 16 + 3))
  const h = heights.reduce((sum, row) => sum + row, 0) + header.length * 19 + 7
  let y = Math.max(40, Math.min(81, 400 - h))
  const body: string[] = []
  for (const text of header) {
    body.push(word(20, y + 15, text, 15, 'start'))
    y += 19
  }
  y += 7
  for (const [j, lines] of rows.entries()) {
    body.push(dot(31, y + 10, 7, layer.key[j].color, '#111', 0.75))
    lines.forEach((text, k) => body.push(word(48, y + 15 + 16 * k, text, 13, 'start')))
    y += heights[j]
  }
  return body.join('')
}

function clusterPoints(layer: MapLayer & Vector, frame: Frame, r: number) {
  const n = layer.features.length
  const edge = num(Math.min(0.58, r / 4))
  const body: string[] = []
  // At 50,000 sites, avoid 100,000 SVG DOM elements in the two-panel export.
  // Bound each path for Qt and use a nonzero fill so overlapping sites retain their colour.
  const groups = layer.key.map(() => [] as string[])
  const flush = (i: number) => {
    if (!groups[i].length) return
    body.push(
      `<path d="${groups[i].join('')}" fill="${xml(layer.key[i].color)}" stroke="#171717" stroke-width="${edge}"/>`,
    )
    groups[i].length = 0
  }
  for (const [j, f] of layer.features.entries()) {
    if (f.geometry.type !== 'Point') throw Error('Cluster maps require individual points.')
    const [x, y] = frame.point(f.geometry.coordinates[0], f.geometry.coordinates[1])
    const i = layer.indices[j]
    if (n < 2000) body.push(dot(x, y, r, layer.key[i].color, '#171717', edge))
    else {
      groups[i].push(`M${num(x - r)} ${num(y)}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 -${r * 2} 0Z`)
      if (groups[i].length === 256) flush(i)
    }
  }
  groups.forEach((_, i) => flush(i))
  return body.join('')
}

export function clusters(a: Analysis) {
  const { observations, result } = a
  if (!observations || result.kind !== 'vector') throw Error('Gi* comparison needs point observations.')
  // Leave the reference proportions intact for ordinary ranges. A column of
  // high-precision endpoints can need a wider key to keep panel A above B.
  const name = result.name.replace(/^Gi\* · /, '')
  const units = a.options.units.trim()
  const measure = units && !name.includes(units) ? `${name} (${units})` : name
  const column = Math.min(
    385,
    Math.max(
      225,
      Math.ceil(advance(measure, 15) / 4) + 34,
      ...observations.key.map((k) => Math.ceil(advance(k.label, 13)) + 64),
    ),
  )
  const pane = 1005 - column
  const frame = projected(a, pane, 398, 0.04)
  const context = contextMarks(a, frame, pane, 398)
  const [w, s, e, n] = a.bounds
  const area = Math.max(0.25 * pane * 398, ((e - w) * (n - s)) / (frame.scale * frame.scale))
  const radius = num(Math.max(0.45, Math.min(6.2, 0.35 * Math.sqrt(area / result.features.length))))
  const body: string[] = []
  for (const [i, layer] of [observations, result].entries()) {
    body.push(
      `<g transform="translate(0 ${i * 427})">`,
      word(7, 24, i ? 'B' : 'A', 22, 'start', true),
      clusterLegend(layer, i ? 'Getis–Ord Gi*' : measure, column),
      `<g transform="translate(${column} 15)">`,
      box(0, 0, pane, 398, '#f3f3f3', 'none'),
      context,
      clusterPoints(layer, frame, radius),
      '</g></g>',
    )
  }
  return canvas(
    'clusters',
    a.options.title,
    a.options.credit,
    `${a.caption}. Both maps use a common extent in EPSG:${a.epsg}. A shows ${measure} and B shows exploratory hot and cold spots. White indicates no significant local cluster at the 90% threshold.${contextNote(a)}`,
    170,
    1020,
    854,
    body.join(''),
    { observationKey: observations.key },
  )
}
