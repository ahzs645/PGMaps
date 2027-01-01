import { toBase64 as base64 } from '@/lib/bytes'
import { geoPath, geoTransform, rgb } from 'd3'
import { encode } from 'fast-png'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import InteriorPointArea from 'jsts/org/locationtech/jts/algorithm/InteriorPointArea.js'
import InteriorPointLine from 'jsts/org/locationtech/jts/algorithm/InteriorPointLine.js'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import type { Analysis, MapLayer, Raster, Vector } from './analysis'
import { GRID, INK, MUTED, PAPER, PT, textWidth, type FigureLayout, type Frame } from './layout'
import { metres, type XY } from './projection'
import { markerOutline, polygonBorder, symbolSize } from './style'

import { xml } from './xml'

export function imageData(layer: MapLayer & Raster) {
  const { width, height } = layer.grid
  const pixels = new Uint8Array(width * height * 4)
  const colors = layer.key.map(({ color }) => {
    const { r, g, b } = rgb(color)
    return [r, g, b, 255]
  })
  layer.indices.forEach((index, i) => {
    if (index >= 0) pixels.set(colors[index], 4 * i)
  })
  const bytes = encode({ width, height, data: pixels, channels: 4 })
  return 'data:image/png;base64,' + base64(bytes)
}

function n(v: number) {
  return +v.toFixed(3)
}
function text(
  x: number,
  y: number,
  value: string,
  pt: number,
  color = INK,
  bold = false,
  anchor = 'start',
  attrs = '',
) {
  return `<text x="${n(x)}" y="${n(y)}" fill="${color}" font-size="${n(pt * PT)}" font-weight="${bold ? 700 : 400}" text-anchor="${anchor}" ${attrs}>${xml(value)}</text>`
}
function rect(x: number, y: number, w: number, h: number, color: string, stroke = 'none', weight = 0.15) {
  return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${color}" stroke="${stroke}" stroke-width="${weight}"/>`
}

function swatch(x: number, y: number, layer: MapLayer, index: number, u: number, context: boolean) {
  const k = layer.key[index]
  const color = xml(k.color)
  if (layer.kind === 'vector' && layer.geometry === 'point')
    return `<circle cx="${x + 2 * u}" cy="${y}" r="${(symbolSize(k) / 2) * u}" fill="${color}" stroke="${INK}" stroke-width="0.1"/>`
  if (layer.kind === 'vector' && layer.geometry === 'line')
    return `<path d="M${x} ${y}h${4 * u}" stroke="${color}" stroke-width="${symbolSize(k, true) * u}"/>`
  if (context)
    return `<rect x="${x}" y="${y - 1.4 * u}" width="${4.1 * u}" height="${2.8 * u}" fill="${color}" fill-opacity="0.13" stroke="${color}" stroke-width="${0.23 * u}"/>`
  return rect(x, y - 1.4 * u, 4.1 * u, 2.8 * u, color, MUTED, 0.08)
}

function mapSvg(a: Analysis, page: FigureLayout, frame: Frame) {
  const { x, y, w, h } = frame
  const {
    u,
    interval,
    scale,
    extent: [west, south, east, north],
  } = page
  const xAt = (e: number) => x + (e - west) / scale,
    yAt = (v: number) => y + (north - v) / scale
  const projection = metres(a.epsg)
  function screen(lng: number, lat: number): XY {
    const [e, v] = projection.forward([lng, lat])
    return [xAt(e), yAt(v)]
  }
  const path = geoPath(
    geoTransform({
      point(lng, lat) {
        this.stream.point(...screen(lng, lat))
      },
    }),
  )
  const marks: string[] = [],
    labels: string[] = []
  let hiddenLabels = 0
  const occupied: [number, number, number, number][] = []
  const labelSize = 6.7 * u
  const reader = new GeoJSONReader(new GeometryFactory())
  function labelAnchor(geometry: GeoJSON.Geometry): XY | undefined {
    if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') {
      const p = InteriorPointArea.getInteriorPoint(reader.read(geometry))
      if (p && booleanPointInPolygon({ type: 'Point', coordinates: [p.x, p.y] }, geometry)) return screen(p.x, p.y)
    } else if (geometry.type === 'LineString' || geometry.type === 'MultiLineString') {
      const p = InteriorPointLine.getInteriorPoint(reader.read(geometry))
      if (p) return screen(p.x, p.y)
    } else if (geometry.type === 'MultiPoint') {
      return screen(geometry.coordinates[0][0], geometry.coordinates[0][1])
    }
  }
  function addLabel(value: unknown, anchor: XY | undefined, r: number) {
    if (value == null || String(value).trim() === '') return
    const label = String(value).trim()
    if (!anchor || labels.length >= 100 || label.length > 180) {
      hiddenLabels++
      return
    }
    const [cx, cy] = anchor
    const tw = textWidth(label, labelSize) + 0.7 * u,
      th = 3.3 * u
    // A polygon or line must be labelled on the feature itself. Only markers use offsets.
    for (const [dx, dy] of r === 0
      ? [[0, 0]]
      : [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
      const left = cx + dx * (r + tw / 2 + 0.6) - tw / 2,
        top = cy + dy * (r + th / 2 + 0.6) - th / 2
      if (left < x + 0.5 || top < y + 0.5 || left + tw > x + w - 0.5 || top + th > y + h - 0.5) continue
      if (occupied.some(([l, t, right, bottom]) => l < left + tw && t < top + th && right > left && bottom > top))
        continue
      occupied.push([left, top, left + tw, top + th])
      labels.push(
        text(
          left + tw / 2,
          top + th * 0.74,
          label,
          labelSize,
          INK,
          false,
          'middle',
          'paint-order="stroke" stroke="white" stroke-width="0.7" stroke-linejoin="round"',
        ),
      )
      return
    }
    hiddenLabels++
  }
  function drawVector(layer: MapLayer & Vector) {
    const points = layer.geometry === 'point'
    const border = polygonBorder(layer.polygonOutline)
    const line = layer.geometry === 'line'
    const context = layer === a.context
    const colours = layer.key.map((k) => xml(k.color))
    const outlines = layer.key.map((k) => markerOutline(k.color))
    const sizes = layer.key.map((k) => symbolSize(k, line) * u)
    // Reserve all site marks before trying candidate label positions.
    if (points && layer.labelField && layer.features.length <= 2500) {
      for (const [i, f] of layer.features.entries())
        if (f.geometry.type === 'Point') {
          const [sx, sy] = screen(f.geometry.coordinates[0], f.geometry.coordinates[1])
          const r = sizes[layer.indices[i]] / 2
          occupied.push([sx - r, sy - r, sx + r, sy + r])
        }
    }
    for (const [i, f] of layer.features.entries()) {
      const index = layer.indices[i],
        color = colours[index],
        size = sizes[index]
      let center: XY | undefined
      if (f.geometry.type === 'Point') {
        center = screen(f.geometry.coordinates[0], f.geometry.coordinates[1])
        marks.push(
          `<circle cx="${n(center[0])}" cy="${n(center[1])}" r="${n(size / 2)}" fill="${color}" stroke="${outlines[index]}" stroke-width="${0.2 * u}"/>`,
        )
      } else {
        const d = path.pointRadius(size / 2)(f.geometry)
        if (!d) continue
        const stroke = points ? outlines[index] : line || context ? color : border.width ? INK : 'none'
        const opacity =
          layer.geometry === 'fill' && !context && border.opacity !== 1 ? ` stroke-opacity="${border.opacity}"` : ''
        marks.push(
          `<path d="${d}" fill="${line ? 'none' : color}" fill-opacity="${context && !points ? 0.13 : 1}" fill-rule="evenodd" stroke="${stroke}"${opacity} stroke-width="${line ? size : (points || context ? 0.23 : border.width) * u}"/>`,
        )
      }
      if (layer.labelField) {
        addLabel(
          f.properties?.[layer.labelField],
          labels.length >= 100 ? undefined : (center ?? labelAnchor(f.geometry)),
          points ? size / 2 : 0,
        )
      }
    }
  }
  for (const layer of [...frame.layers].reverse()) {
    if (layer.kind === 'vector') drawVector(layer)
    else {
      const g = layer.grid
      marks.push(
        `<image x="${n(xAt(g.originX))}" y="${n(yAt(g.originY))}" width="${n((g.width * g.cellSize) / scale)}" height="${n((g.height * g.cellSize) / scale)}" preserveAspectRatio="none" image-rendering="pixelated" xlink:href="${imageData(layer)}"/>`,
      )
    }
  }
  const ticks: string[] = []
  const grid: string[] = []
  for (let e = Math.ceil(west / interval) * interval; e < east; e += interval) {
    const tx = n(xAt(e))
    grid.push(`M${tx} ${y}v${h}`)
    if (tx > x + 5 * u && tx < x + w - 5 * u)
      ticks.push(text(tx, y + h + 3.25 * u, String(e), 6.25 * u, MUTED, false, 'middle'))
  }
  for (let v = Math.ceil(south / interval) * interval; v < north; v += interval) {
    const ty = n(yAt(v))
    grid.push(`M${x} ${ty}h${w}`)
    if (ty > y + 6 * u && ty < y + h - 6 * u)
      ticks.push(
        text(
          0,
          0,
          String(v),
          6.25 * u,
          MUTED,
          false,
          'middle',
          `transform="translate(${x - 1.4 * u} ${ty}) rotate(-90)"`,
        ),
      )
  }
  const box = rect(x, y, w, h, PAPER)
  const svg = `<g id="${frame.id}" stroke-linejoin="round"><clipPath id="clip-${frame.id}">${box}</clipPath>${box}
    <path stroke="${GRID}" stroke-width="0.11" d="${grid.join('')}"/>
    <g clip-path="url(#clip-${frame.id})">${marks.join('')}${labels.join('')}</g>
    ${rect(x, y, w, h, 'none', INK, 0.23 * u)}${ticks.join('')}</g>`
  return { svg, hiddenLabels }
}

/** Vector geometry, editable text and one embedded, unresampled image per analytical raster. */
export function figureSvg(a: Analysis, page: FigureLayout) {
  const { width, height, u, legend, scaleX, scaleY, arrowX, ruler } = page
  const items: string[] = []
  const warnings = [...page.warnings]
  for (const frame of page.frames) {
    const drawn = mapSvg(a, page, frame)
    items.push(drawn.svg)
    if (drawn.hiddenLabels) warnings.push(`${drawn.hiddenLabels} labels omitted to avoid overlap in ${frame.id}.`)
  }
  for (const b of page.bars) items.push(rect(b.x, b.y, b.w, b.h, b.color))
  for (const t of page.labels)
    items.push(
      text(
        t.x + (t.end ? t.w : 0),
        t.y + t.h * 0.75,
        t.text,
        t.size,
        t.color,
        t.bold,
        t.end ? 'end' : 'start',
        `id="${t.id}"`,
      ),
    )
  function entry(x: number, y: number, layer: MapLayer, index: number, name: string) {
    const [first, ...rest] = name.split('\n')
    const height = rest.length * legend.leading
    items.push(swatch(x, y + height / 2, layer, index, u, layer === a.context))
    const baseline = y + legend.size * PT * 0.34
    items.push(text(x + 6 * u, baseline, first, legend.size))
    rest.forEach((line, i) => items.push(text(x + 6 * u, baseline + (i + 1) * legend.leading, line, legend.size)))
    return height
  }
  let wrapped = 0
  legend.entries.forEach((k, i) => {
    wrapped += entry(legend.x, legend.y + (i + 0.5) * legend.row + wrapped, a.result, i, k.label)
  })
  page.extra.forEach(({ x, y, layer, name, index }) => entry(x, y, layer, index, name))
  const bx = scaleX + 1.25 * u,
    by = scaleY + 4.6 * u
  items.push(`<g id="scale">${rect(bx, by, ruler.pixels, 1.25 * u, 'white', INK)}${rect(bx, by, ruler.pixels / 2, 1.25 * u, INK)}
    ${text(bx, by - 1.25 * u, '0', 6.5 * u, INK, false, 'middle')}${text(bx + ruler.pixels, by - 1.25 * u, ruler.label, 6.5 * u, INK, false, 'middle')}</g>`)
  items.push(`<g id="grid-north" transform="translate(${arrowX} ${scaleY}) scale(${u})">${text(0, 1.65, 'N', 6.8, INK, true, 'middle')}
    <path d="M0 2.5L-2.1 8 0 7.1 2.1 8Z" fill="white" stroke="${INK}" stroke-width=".3"/><path d="M0 2.5L-2.1 8 0 7.1Z" fill="${INK}"/></g>`)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}" font-family="DejaVu Sans, Arial, sans-serif" role="img">
    <title>${xml(a.options.title)}</title><desc>${xml(a.caption)}. ${a.count} features. EPSG:${a.epsg}. ${xml(a.options.credit)}</desc>
    ${rect(0, 0, width, height, 'white')}${items.join('\n')}</svg>`
  return { svg, warnings }
}
