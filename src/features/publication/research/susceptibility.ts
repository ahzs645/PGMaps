import { geoStream, quadtree } from 'd3'
import { scaleBarFor } from '@/components/ui/map-scale'
import type { Analysis } from '../analysis'
import { PT, textWidth } from '../layout'
import { metres, type XY } from '../projection'
import { xml } from '../xml'
import { box, canvas, dot, geographicPath, num, path, word, type XYTransform } from './art'
import { classSharePie } from './inset'
import { polygonPaths } from './polygonPaths'
import type { Relief } from './relief'

const left = 56,
  right = 1548,
  top = 56,
  bottom = 1477

// Fit the polygons around the actual footprint of the chart and key.
// Check intersections with each horizontal band even for long, unsplit edges.
function fit(a: Analysis) {
  const crs = metres(a.epsg)
  const [w, s, e, n] = a.bounds
  const vertices: (XY | null)[] = []
  const visitor = {
    point(lon: number, lat: number) {
      vertices.push(crs.forward([lon, lat] as XY))
    },
    lineEnd() {
      vertices.push(null)
    },
    lineStart() {},
    polygonStart() {},
    polygonEnd() {},
    sphere() {},
  }
  if (a.result.kind === 'vector') for (const f of a.result.features) geoStream(f.geometry, visitor)
  let scale = Math.max((n - s) / 1360, (e - w) / 1420)
  if (!(scale > 0 && Number.isFinite(scale))) throw Error('Choose polygons with a finite, nonzero extent.')
  const y = (north: number) => (bottom + top) / 2 + ((s + n) / 2 - north) / scale
  let offset = 0
  const x = (east: number) => offset + (east - w) / scale
  for (let k = 0; k < 24; k++) {
    let lo = 86,
      hi = right - 30 - (e - w) / scale
    let last: XY | null = null,
      first: XY | null = null
    function check(p: XY) {
      const u = (p[0] - w) / scale,
        v = y(p[1])
      if (v < 302) hi = Math.min(hi, 1345 - u)
      if (v >= 534) lo = Math.max(lo, (v > 1025 ? 690 : 577) - u)
    }
    function edge(p: XY, q: XY) {
      for (const boundary of [301.99, 534, 1025.01]) {
        const t = (boundary - y(p[1])) / (y(q[1]) - y(p[1]))
        if (t > 0 && t < 1) {
          const u = (p[0] + t * (q[0] - p[0]) - w) / scale
          if (boundary < 302) hi = Math.min(hi, 1345 - u)
          else lo = Math.max(lo, (boundary > 1025 ? 690 : 577) - u)
        }
      }
    }
    for (const p of vertices) {
      if (!p) {
        if (last && first) edge(last, first)
        last = first = null
        continue
      }
      check(p)
      if (last) edge(last, p)
      else first = p
      last = p
    }
    if (hi >= lo) {
      offset = Math.min(hi, Math.max(lo, 802 - (e - w) / (2 * scale) + 30))
      const point: XYTransform = (lon, lat) => {
        const [u, v] = crs.forward([lon, lat])
        return [x(u), y(v)]
      }
      const inverse = (px: number, py: number) =>
        crs.inverse([w + (px - offset) * scale, (s + n) / 2 + ((bottom + top) / 2 - py) * scale] as XY)
      return { point, draw: geographicPath(point), inverse, x, y, scale }
    }
    scale *= 1.06
  }
  throw Error('Choose a smaller study region for the inset.')
}

function degrees(v: number, step: number, lat: boolean) {
  const sign = lat ? (v < 0 ? 'S' : 'N') : v < 0 ? 'W' : 'E'
  const minutes = Math.round(Math.abs(v) * 60)
  if (step >= 1 / 60 - 1e-9 && Math.abs(step * 60 - Math.round(step * 60)) < 1e-6)
    return `${Math.floor(minutes / 60)}°${minutes % 60 ? String(minutes % 60) + '′' : ''}${sign}`
  return `${+Math.abs(v).toFixed(Math.min(9, Math.ceil(-Math.log10(step)) + 1))}°${sign}`
}

function edgeLabels(frame: ReturnType<typeof fit>) {
  const parts: string[] = []
  for (const lat of [false, true]) {
    const start = lat ? -bottom : left,
      stop = lat ? -top : right
    const position = (p: number, side: number) => (lat ? frame.inverse(side, -p)[1] : frame.inverse(p, side)[0])
    for (const [i, side] of (lat ? [left, right] : [top, bottom]).entries()) {
      const low = position(start, side),
        high = position(stop, side)
      const spacing = (high - low) / (lat ? 3 : 4)
      if (!(spacing > 0 && Number.isFinite(spacing))) continue
      const unit = 10 ** Math.floor(Math.log10(spacing))
      const interval = unit * ([1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((d) => unit * d >= spacing) ?? 10)
      // Floating-point increments can stall above MAX_SAFE_INTEGER on tiny extents.
      const first = Math.ceil(low / interval)
      if (!Number.isSafeInteger(first) || interval < 1e-9) continue
      for (let j = 0; j < 8 && first + j <= Math.floor(high / interval); j++) {
        const value = (first + j) * interval
        let a = start,
          b = stop
        // Traverse a projected edge. Linear interpolation in degrees would drift in the corners.
        for (let l = 0; l < 24; l++) {
          const mid = (a + b) / 2
          if (position(mid, side) < value) a = mid
          else b = mid
        }
        const text = degrees(value, interval, lat)
        const size = Math.min(39, 265 / text.length)
        const reserve = text.length * size * 0.33
        if (a < start + reserve - 34 || a > stop - reserve + 34) continue
        parts.push(
          lat
            ? word(0, 0, text, size, 'middle', false, `transform="translate(${i ? 1590 : 39} ${num(-a)}) rotate(-90)"`)
            : word(a, i ? 1524 : 43, text, size),
        )
      }
    }
  }
  return parts.join('')
}

// Reserve the printed silhouettes, including the callouts and scale labels.
// In local viewBox units a marker has a diameter of just under 20.
type Rect = [number, number, number, number]
const furniture: Rect[] = [
  [left, 526, 583, 1054],
  [78, 1040, 671, 1329],
  [left, 1330, 697, 1432],
  [1381, 65, right, 288],
]
const labelWidth = (text: string, size: number) => textWidth(text.replace(/[mw]/g, 'M'), size) / PT
const overlaps = ([x, y, r, b]: Rect, [x0, y0, x1, y1]: Rect) => x < x1 && r > x0 && y < y1 && b > y0

function annotations(a: Analysis, frame: ReturnType<typeof fit>, body: string[]) {
  const context = a.context
  if (!context) return { note: '', stats: {} }
  const field = a.options.contextLabelField
  const points = quadtree<XY>()
  const candidates: { text: string; anchors: XY[] }[] = []
  let hidden = 0
  for (const f of context.features) {
    const g = f.geometry
    if (g.type !== 'Point' && g.type !== 'MultiPoint') {
      body.push(path(frame.draw(g) ?? '', '#151515', 3, 'none', 'stroke-dasharray="21 12"'))
      continue
    }
    const anchors: XY[] = []
    for (const [lon, lat] of g.type === 'Point' ? [g.coordinates] : g.coordinates) {
      const [x, y] = frame.point(lon, lat)
      if (x < left || x > right || y < top || y > bottom) continue
      if (furniture.some((r) => overlaps(r, [x - 11, y - 11, x + 11, y + 11]))) {
        hidden++
        continue
      }
      // Index exactly the coordinates written to SVG, including coincident sites.
      const p: XY = [num(x), num(y)]
      points.add(p)
      anchors.push(p)
      body.push(dot(x, y, 8.5, 'white', '#131313', 2.7))
    }
    // Label the feature once, even if several members of a MultiPoint are visible.
    const value = field ? f.properties?.[field] : undefined
    const text =
      typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)) ? String(value).trim() : ''
    if (anchors.length && text) candidates.push({ text, anchors })
  }

  // Every visible marker participates, including those later in input order.
  // The spatial index avoids scanning a dense layer for every trial placement.
  function coversMarker([x, y, r, b]: Rect) {
    let hit = false
    points.visit((node, x0, y0, x1, y1) => {
      if (hit || x0 > r + 11 || y0 > b + 11 || x1 < x - 11 || y1 < y - 11) return true
      if (!node.length) {
        const [px, py] = node.data
        hit = px >= x - 11 && px <= r + 11 && py >= y - 11 && py <= b + 11
      }
      return hit
    })
    return hit
  }
  const occupied = furniture.slice(),
    used: XY[] = []
  function place(text: string, [x, y]: XY) {
    if (used.some(([u, v]) => Math.hypot(u - x, v - y) < 18)) return false
    const w = labelWidth(text, 30) + 10,
      h = 42
    if (w > 650) return false
    const clampX = (u: number) => Math.min(right - w - 5, Math.max(left + 5, u))
    const clampY = (v: number) => Math.min(bottom - h - 5, Math.max(top + 5, v))
    for (const [u, v] of [
      [x + 15, clampY(y - h)],
      [x - w - 15, clampY(y - h)],
      [x + 15, clampY(y + 1)],
      [x - w - 15, clampY(y + 1)],
      [clampX(x - w / 2), y - h - 15],
      [clampX(x - w / 2), y + 15],
    ]) {
      const bounds: Rect = [u, v, u + w, v + h]
      if (
        u < left + 5 ||
        v < top + 5 ||
        u + w > right - 5 ||
        v + h > bottom - 5 ||
        occupied.some((r) => overlaps(r, bounds)) ||
        coversMarker(bounds)
      )
        continue
      body.push(
        word(
          u + 4,
          v + 30,
          text,
          30,
          'start',
          false,
          'fill="#fff" stroke="#222" stroke-width="2.8" paint-order="stroke"',
        ),
      )
      occupied.push(bounds)
      used.push([x, y])
      return true
    }
    return false
  }
  for (const { text, anchors } of candidates) {
    if (used.length >= 40) break
    if (text.length <= 100) anchors.some((p) => place(text, p))
  }
  const omitted = candidates.length - used.length
  let note = hidden
    ? ` ${hidden} context marker${hidden === 1 ? '' : 's'} omitted beneath the chart or map symbols.`
    : ''
  if (omitted) note += ` ${omitted} context label${omitted === 1 ? '' : 's'} omitted to avoid crowding.`
  if (field && context.geometry !== 'point') note += ' Context labels are available for point features only.'
  return { note, stats: { placedLabels: used.length, omittedLabels: omitted, hiddenMarkers: hidden } }
}

export function susceptibility(a: Analysis, relief?: Relief) {
  const layer = a.result
  if (
    layer.kind !== 'vector' ||
    layer.geometry !== 'fill' ||
    layer.key.length !== 4 ||
    layer.key.some((k) => k.key === 'missing')
  )
    throw Error(
      'This inset needs four ordered polygon classes with no missing values. Check the field and class breaks.',
    )
  const frame = fit(a)
  const body = [
    `<defs><clipPath id="frame">${box(left, top, right - left, bottom - top, 'white', 'none')}</clipPath></defs><g clip-path="url(#frame)">`,
  ]
  let partial = false
  if (relief) {
    const [w, s, e, n] = relief.bounds
    if (a.epsg !== relief.epsg) throw Error(`Use a hillshade in EPSG:${a.epsg}, the map’s projection.`)
    if (frame.x(e) <= left || frame.y(n) >= bottom || frame.x(w) >= right || frame.y(s) <= top)
      throw Error('This hillshade lies outside the print frame.')
    partial = frame.x(w) > left || frame.x(e) < right || frame.y(n) > top || frame.y(s) < bottom
    body.push(
      `<image x="${num(frame.x(w))}" y="${num(frame.y(n))}" width="${num((e - w) / frame.scale)}" height="${num((n - s) / frame.scale)}" preserveAspectRatio="none" xlink:href="${xml(relief.url)}"/>`,
    )
  }
  for (const [i, f] of layer.features.entries()) {
    const fill = layer.key[layer.indices[i]].color
    for (const d of polygonPaths(f.geometry, frame.point)) body.push(path(d, fill, 0.66, fill))
  }
  const details = annotations(a, frame, body)
  body.push(
    '</g>',
    // The Qt SVG reader ignores clipPath, so also cover the map margins.
    box(0, 0, 1604, top, 'white', 'none'),
    box(0, bottom, 1604, 1536 - bottom, 'white', 'none'),
    box(0, top, left, bottom - top, 'white', 'none'),
    box(right, top, 1604 - right, bottom - top, 'white', 'none'),
    box(left, top, right - left, bottom - top, 'none', 'black', 3.5),
    edgeLabels(frame),
    word(1469, 120, 'N', 49),
    path('M1469 126 L1486 184 L1544 201 L1486 218 L1469 276 L1452 218 L1394 201 L1452 184Z', '#000', 5, '#fff'),
  )
  const entries = layer.key.map((k) => ({ value: k.areaKm2!, label: k.label, color: k.color }))
  if (entries.some((d) => d.label.length > 16) || layer.name.length > 34)
    throw Error('Use short class names (up to 16 characters) and a legend title up to 34 characters for this inset.')
  body.push(`<g transform="translate(49 530) scale(.632)">${classSharePie(entries, 'pie', !!relief)}</g>`)
  body.push(
    box(89, 1047, 573, 274, 'white', 'black', 2.2),
    word(109, 1100, layer.name, Math.min(36, 850 / layer.name.length, 535 / labelWidth(layer.name, 1)), 'start'),
  )
  entries.forEach((e, i) =>
    body.push(
      box(110, 1117 + 49 * i, 63, 33, e.color, '#222', 1.4),
      word(189, 1147 + i * 49, e.label, Math.min(36, 458 / labelWidth(e.label, 1)), 'start'),
    ),
  )
  const unit = scaleBarFor(frame.scale, 176)!
  for (let i = 0; i <= 3; i++) {
    const x = 80 + i * unit.pixels
    if (i !== 3) body.push(box(x, 1394, unit.pixels, 30, i === 1 ? 'white' : 'black', '#000', 1.8))
    const label =
      unit.meters >= 1000
        ? `${(i * unit.meters) / 1000}${i === 3 ? ' km' : ''}`
        : `${+(unit.meters * i).toPrecision(4)}${i === 3 ? ' m' : ''}`
    body.push(word(x, 1376, label, Math.min(34, (unit.pixels * 1.8) / label.length)))
  }
  return canvas(
    'susceptibility',
    a.options.title,
    a.options.credit,
    `${layer.name}. Class shares by polygon area. Coordinate labels are WGS 84. Distances in EPSG:${a.epsg}.${relief ? ' Hillshade: ' + relief.name + '.' : ''}${partial ? ' Hillshade covers only part of the map frame.' : ''}${details.note}`,
    170,
    1604,
    1536,
    body.join(''),
    {
      scaleBarMetres: unit.meters * 3,
      hillshade: relief?.name,
      ...details.stats,
      ...(partial ? { partialHillshade: true } : {}),
    },
  )
}
