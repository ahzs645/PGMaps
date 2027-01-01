import { scaleBarFor } from '@/components/ui/map-scale'
import type { Analysis } from '../analysis'
import { PT, textWidth, wrap } from '../layout'
import { metres, type Bounds, type XY } from '../projection'
import { box, canvas, dot, geographicPath, mapFrame, num, path, polygonMarks, word, type Illustration } from './art'

const width = 1500,
  height = 1498
const cyan = '#39edf8'
const ink = '#101010'
const advance = (s: string, size: number, bold = false) => textWidth(s, size / PT, bold)

function fit(text: string, target: number, available: number, bold = false) {
  const size = Math.min(target, available / advance(text, 1, bold))
  if (size < 22) throw Error('Shorten the title, key or class names for the corridor figure.')
  return num(size)
}

type Station = { x: number; y: number; name: string }

/** Reserve four-unit squares in print coordinates, independent of output DPI.
 * A label needs clear space both for its text and for its leader, including
 * previously placed leaders. Stations retain their exact projected positions. */
function callouts(sites: Station[], edges: XY[], key: Bounds, horizontal: boolean) {
  const cell = 4,
    stride = width / cell
  const occupied = new Uint8Array(stride * Math.ceil(height / cell))
  function rect([x1, y1, x2, y2]: Bounds, write = false) {
    for (let row = Math.floor(y1 / cell); row <= Math.floor(y2 / cell); row++) {
      for (let x = Math.floor(x1 / cell); x <= Math.floor(x2 / cell); x++) {
        const k = row * stride + x
        if (write) occupied[k] = 1
        else if (occupied[k]) return false
      }
    }
    return true
  }
  function leader(from: Station, x: number, y: number, write = false) {
    const length = Math.hypot(x - from.x, y - from.y)
    // Start outside the source's reserved marker so its own leader can leave it.
    for (let d = 22; d < length; d += 2) {
      const u = from.x + ((x - from.x) * d) / length,
        v = from.y + ((y - from.y) * d) / length
      if (!rect([u - 1, v - 1, u + 1, v + 1], write)) return false
    }
    return true
  }
  rect(key, true)
  for (const { x, y } of sites) rect([x - 9, y - 9, x + 9, y + 9], true)
  const labels: string[] = []
  const offsets = [-28, 20, -76, 68, 0, -124, 116, -172, 164]
  function connector(site: Station, x: number, y: number) {
    const line = `M${num(site.x)} ${num(site.y)}L${num(x)} ${num(y)}`
    return path(line, 'white', 4) + path(line, ink, 1.8)
  }
  // Along east-west lines a uniform slant frees room for adjacent stops.
  // Test a chain of overlapping squares covering the rotated label.
  const angle = (54 * Math.PI) / 180
  const c = Math.cos(angle),
    s = Math.sin(angle)
  function rotatedBox(x: number, y: number, side: number, w: number, write = false) {
    for (let d = 3; d < w + cell; d += cell) {
      for (let t = -16; t <= 16; t += cell) {
        const u = x + side * d * c + t * s,
          v = y - side * d * s + t * c
        if (u < 22 || u > 1478 || v < 158 || v > 1340) return false
        if (!rect([u - 3, v - 3, u + 3, v + 3], write)) return false
        const edge = edges[Math.floor(v)]
        if (!write && u + 4 >= edge[0] && u - 4 <= edge[1]) return false
      }
    }
    return true
  }
  function angled(site: Station, size: number, w: number) {
    for (const shift of [0, -43, 43, -86, 86])
      for (let length = 52; length <= 228; length += 16) {
        for (const side of [1, -1]) {
          const x = site.x + side * length * c + shift * s,
            y = site.y - side * length * s + shift * c
          if (!leader(site, x, y) || !rotatedBox(x, y, side, w)) continue
          rotatedBox(x, y, side, w, true)
          leader(site, x, y, true)
          labels.push(
            connector(site, x, y) +
              `<g transform="translate(${num(x)} ${num(y)}) rotate(-54)">` +
              box(side > 0 ? 0 : -w, -18, w, 36, 'white', 'none') +
              word(side * 8, size * 0.34, site.name, num(size), side > 0 ? 'start' : 'end') +
              '</g>',
          )
          return
        }
      }
  }
  for (const site of sites) {
    if (!site.name || site.name.length > 100) continue
    const size = Math.min(horizontal ? 27 : 29, 425 / advance(site.name, 1))
    if (size < 22) continue
    const w = advance(site.name, size) + 16
    if (horizontal) {
      angled(site, size, w)
      continue
    }
    let best: { cost: number; x: number; y: number; side: number; bounds: Bounds } | undefined
    for (const dy of offsets) {
      const y = site.y + dy
      if (y < 172 || y > 1325) continue
      // Keep text outside the mapped polygons across the full height of the name.
      let left = site.x - 52,
        right = site.x + 52
      for (let j = Math.floor(y - 24); j <= y + 24; j++) {
        left = Math.min(left, edges[j][0] - 16)
        right = Math.max(right, edges[j][1] + 16)
      }
      for (const side of [1, -1]) {
        const x = side > 0 ? right : left
        const x1 = side > 0 ? x : x - w
        const bounds: Bounds = [x1 - 3, y - 21, x1 + w + 3, y + 21]
        if (bounds[0] < 15 || bounds[2] > width - 15) continue
        const cost = Math.hypot(x - site.x, dy) + Math.abs(dy + 28) * 0.28 + (side < 0 ? 18 : 0)
        if ((best && cost >= best.cost) || !rect(bounds) || !leader(site, x, y)) continue
        best = { cost, x, y, side, bounds }
      }
    }
    if (!best) continue
    const { x, y, side, bounds } = best
    rect(bounds, true)
    leader(site, x, y, true)
    labels.push(
      connector(site, x, y) +
        box(bounds[0] + 3, y - 18, w, 36, 'white', 'none') +
        word(x + side * 8, y + size * 0.34, site.name, num(size), side > 0 ? 'start' : 'end'),
    )
  }
  return labels
}

export function corridor(a: Analysis): Illustration {
  const layer = a.result,
    context = a.context
  if (layer.kind !== 'vector' || layer.geometry !== 'fill')
    throw Error('Choose a polygon layer for the corridor figure.')
  if (!context || context.geometry !== 'point')
    throw Error('Select a point context layer for stations or observation sites.')
  const labelField = a.options.contextLabelField
  const crs = metres(a.epsg)
  const bounds: Bounds = [...a.bounds]
  const sites: Station[] = []
  for (const { geometry: g, properties: p } of context.features) {
    if (g.type !== 'Point' && g.type !== 'MultiPoint') throw Error('Choose a point context layer.')
    const value = labelField && p && Object.prototype.hasOwnProperty.call(p, labelField) ? p[labelField] : null
    const name =
      typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
        ? String(value).trim().replace(/\s+/g, ' ')
        : ''
    for (const coordinate of g.type === 'Point' ? [g.coordinates] : g.coordinates) {
      const [x, y] = crs.forward([coordinate[0], coordinate[1]] as XY)
      bounds[0] = Math.min(bounds[0], x)
      bounds[1] = Math.min(bounds[1], y)
      bounds[2] = Math.max(bounds[2], x)
      bounds[3] = Math.max(bounds[3], y)
      sites.push({ x, y, name })
    }
  }
  const heading = a.options.legendTitle.trim() || (layer.style.type === 'simple' ? 'Map symbols' : layer.name)
  const entries = layer.key
  const labels = [context.name, ...entries.map((k) => k.label)]
  const font = Math.min(...labels.map((v) => fit(v, 29, 530, true)))
  const headingSize = fit(heading, 32, 600, true)
  const keyTop = 1358 - (entries.length + 2) * 49
  const keyRight = Math.max(
    38 + advance(heading, headingSize, true),
    ...labels.map((label) => 114 + advance(label, font, true)),
  )
  // A vertical corridor can use the full height beside the legend. A wide
  // corridor fits above it. Keep both extents and the scale bar in grid metres.
  function frame(x: number, y: number, w: number, h: number) {
    const f = mapFrame(bounds, w, h, 0)
    return { x: (e: number) => f.x(e) + x, y: (n: number) => f.y(n) + y, scale: f.scale }
  }
  const tall = frame(keyRight + 38, 179, width - keyRight - 462, 1108)
  const wide = frame(84, 334, width - 168, keyTop - 418)
  const map = tall.scale <= wide.scale ? tall : wide
  const draw = geographicPath((lon, lat) => {
    const [e, n] = crs.forward([lon, lat] as XY)
    return [map.x(e), map.y(n)]
  })
  const edges: XY[] = Array.from({ length: height }, () => [Infinity, -Infinity])
  if (labelField)
    for (const f of layer.features) {
      const [[left, top], [right, bottom]] = draw.bounds(f.geometry)
      for (let j = Math.floor(top); j <= bottom; j++) {
        edges[j][0] = Math.min(left, edges[j][0])
        edges[j][1] = Math.max(right, edges[j][1])
      }
    }
  const points = sites
    .map(({ x, y, name }) => ({ x: map.x(x), y: map.y(y), name }))
    .sort((p, q) => p.y - q.y || p.x - q.x)
  const calls = labelField
    ? callouts(
        points,
        edges,
        [8, keyTop - 15, keyRight + 10, 1364],
        bounds[2] - bounds[0] > 1.4 * (bounds[3] - bounds[1]),
      )
    : []
  const title = a.options.title.trim()
  const size = fit(title, 72, 1200, true)
  const titleWidth = advance(title, size, true) + 40
  const body = [
    box(0, 0, width, height, '#f8f8f4', 'none'),
    box((width - titleWidth) / 2, 14, titleWidth, 115, 'white', 'none'),
    word(750, 72 + size * 0.33, title, size, 'middle', true),
    word(75, 42, 'N', 32, 'middle', true),
    path('M75 53 L38 148 L75 120 L112 148 Z', ink, 5, 'white'),
    path('M75 53 L38 148 L75 120 Z', ink, 2, ink),
    polygonMarks(layer, draw, '#202020', 1.2),
    `<g id="station-callouts">${calls.join('')}</g>`,
    `<g id="station-points">${points.map(({ x, y }) => dot(x, y, 9, cyan, ink, 2)).join('')}</g>`,
    dot(53, keyTop + 21, 9, cyan, ink, 2),
    word(96, keyTop + 31, context.name, font, 'start', true),
    word(22, keyTop + 80, heading, headingSize, 'start', true),
  ]
  entries.forEach((entry, i) => {
    const y = keyTop + 103 + i * 49
    body.push(box(22, y, 61, 34, entry.color, ink, 1.3), word(96, y + 27, entry.label, font, 'start', true))
  })
  const unit = scaleBarFor(map.scale, 213)
  if (!unit || unit.meters < 0.01) throw Error('Choose a corridor with a measurable extent.')
  const half = unit.pixels
  const scale = unit.meters >= 1000 ? 1000 : unit.meters >= 1 ? 1 : 0.01
  const suffix = scale === 1000 ? 'km' : scale === 1 ? 'm' : 'cm'
  for (let i = 0; i <= 2; i++) {
    const x = 36 + i * half
    if (i !== 2) body.push(box(x, 1449, half, 12, i === 0 ? ink : 'white', ink, 2))
    body.push(word(x, 1431, String(+((i * unit.meters) / scale).toPrecision(5)) + (i === 2 ? ' ' + suffix : ''), 29))
  }
  const zone = a.epsg === 3005 ? 'NAD83 / BC Albers' : `WGS 84 / UTM zone ${a.epsg % 100}${a.epsg >= 32700 ? 'S' : 'N'}`
  const credit = wrap(a.options.credit, 920, 21 / PT)
  if (credit.length > 4) throw Error('Use a shorter source credit for the corridor figure.')
  body.push(word(1468, 1468 - 25 * credit.length - 6, zone, 26, 'end', true))
  credit.forEach((line, i) => body.push(word(1468, 1468 - 25 * (credit.length - 1 - i), line, 21, 'end')))
  const count = points.length
  const omitted = labelField ? count - calls.length : 0
  const note = [`${layer.name}. ${count} ${count === 1 ? 'location' : 'locations'} from ${context.name}.`]
  if (labelField) note.push(`${calls.length} ${calls.length === 1 ? 'label' : 'labels'} placed.`)
  if (omitted) note.push(`${omitted} missing or crowded ${omitted === 1 ? 'label' : 'labels'} omitted.`)
  note.push(`Grid north and distances in EPSG:${a.epsg}.`)
  return canvas('corridor', title, a.options.credit, note.join(' '), 170, width, height, body.join(''), {
    stationCount: count,
    labelsPlaced: calls.length,
    labelsOmitted: omitted,
    scaleBarMetres: unit.meters * 2,
    metresPerUnit: map.scale,
  })
}
