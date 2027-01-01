import { color, geoClipRectangle, geoPath, geoTransform, ticks } from 'd3'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import InteriorPointArea from 'jsts/org/locationtech/jts/algorithm/InteriorPointArea.js'
import InteriorPointLine from 'jsts/org/locationtech/jts/algorithm/InteriorPointLine.js'
import { decode, encode } from 'fast-png'
import { scaleBarFor } from '@/components/ui/map-scale'
import { panelLayers, type Analysis, type MapLayer, type Vector } from '../analysis'
import { textWidth, PT } from '../layout'
import { fitExtent, metres, type Bounds, type XY } from '../projection'
import { markerOutline, symbolSize } from '../style'
import { box, canvas, dot, num, path, word, type Illustration } from './art'
import type { Relief } from './relief'

/** Row-major detail panels b1–b4, then field photographs c and d. Null slots are optional. */
export interface PlateMedia {
  images?: (string | null)[]
  captions?: (string | null)[]
  credit?: string
}
const png = 'data:image/png;base64,'
const jpeg = 'data:image/jpeg;base64,'
const MB = 1024 * 1024
const invalid = 'Use a complete, static PNG or JPEG from your device.'
const paper = '#fff'
const ink = '#111'
const halo = 'fill="#111" stroke="#fff" stroke-width="4" paint-order="stroke" stroke-linejoin="round"'

// Inspect container headers without inflating user-controlled image data in the worker.
// No URL, HTML, SVG or arbitrary MIME value ever reaches the image's href.
function dimensions(d: DataView, isPng: boolean) {
  const size = d.byteLength
  if (isPng) {
    if (
      size < 57 ||
      d.getUint32(0) !== 0x89504e47 ||
      d.getUint32(4) !== 0x0d0a1a0a ||
      d.getUint32(8) !== 13 ||
      d.getUint32(12) !== 0x49484452
    )
      throw Error(invalid)
    let data = false
    for (let i = 33; i + 12 <= size; ) {
      const length = d.getUint32(i)
      const type = d.getUint32(i + 4)
      i += 12 + length
      if (type === 0x6163544c || type === 0x49484452) throw Error(invalid) // acTL or a second IHDR
      if (type === 0x49444154 && length) data = true
      if (type === 0x49454e44 && !length && i === size && data) return [d.getUint32(16), d.getUint32(20)]
    }
  } else {
    if (size < 18 || d.getUint16(0) !== 0xffd8 || d.getUint16(size - 2) !== 0xffd9) throw Error(invalid)
    let width = 0,
      height = 0
    for (let i = 2; i + 4 <= size; ) {
      if (d.getUint8(i++) !== 255) break
      while (i < size && d.getUint8(i) === 255) i++
      if (i + 3 > size) break
      const marker = d.getUint8(i++)
      const length = d.getUint16(i)
      if (length < 2 || i + length > size - 2) break
      if (marker === 0xda && i + length < size - 2 && width && height) return [width, height]
      if (marker >= 0xc0 && marker <= 0xc2 && length >= 11) {
        if (width || height) break
        width = d.getUint16(i + 5)
        height = d.getUint16(i + 3)
      }
      i += length
    }
  }
  throw Error(invalid)
}

function inspect(url: string) {
  if (typeof url !== 'string' || !(url.startsWith(png) || url.startsWith(jpeg))) throw Error(invalid)
  const encoded = url.slice(url.indexOf(',') + 1)
  if (encoded.length > 4 * Math.ceil((8 * MB) / 3)) throw Error('Use at most 8 MB per image.')
  if (encoded.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw Error(invalid)
  const raw = atob(encoded)
  if (raw.length > 8 * MB) throw Error('Use at most 8 MB per image.')
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0))
  const [width, height] = dimensions(new DataView(bytes.buffer), url.startsWith(png))
  if (!width || !height || width * height > 20_000_000) throw Error('Choose an image of up to 20 million pixels.')
  return { width, height, bytes: raw.length }
}

function panels({ images = [], captions = [], credit = '' }: PlateMedia) {
  if (!Array.isArray(images) || !Array.isArray(captions) || images.length > 6 || captions.length > 6)
    throw Error('Use four detail slots followed by up to two photographs.')
  let size = 0
  const slots = Array.from({ length: 6 }, (_, i) => {
    const url = images[i],
      text = captions[i] ?? ''
    if (typeof text !== 'string' || text.length > 100) throw Error('Use a short caption for each image.')
    const caption = text.trim().replace(/\s+/g, ' ')
    const info = url == null ? null : inspect(url)
    size += info?.bytes ?? 0
    return { url, caption, info, index: i }
  })
  if (size > 24 * MB) throw Error('Use at most 24 MB for all images together.')
  if (typeof credit !== 'string' || (size && !credit.trim()) || credit.length > 400)
    throw Error('Add a short source credit for the supplied images.')
  return { slots, credit: size ? credit.trim() : '' }
}

type Slot = ReturnType<typeof panels>['slots'][number]
type Layer = MapLayer & Vector
type Screen = { w: number; h: number; extent: Bounds; scale: number }
const pxWidth = (s: string, font: number) => textWidth(s, font) / PT
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(x, hi))
const project = ({ extent: [w, , , n], scale }: Screen, x: number, y: number): XY => [(x - w) / scale, (n - y) / scale]

// Prepare projected vertices once for the overview and every detail map.
function prepare(layer: Layer, crs: ReturnType<typeof metres>, labelField: string, sites?: XY[]) {
  function vertex(p: number[]) {
    const xy = crs.forward([p[0], p[1]] as XY)
    sites?.push(xy)
    return xy
  }
  function shape(g: GeoJSON.Geometry): GeoJSON.Geometry {
    switch (g.type) {
      case 'Point':
        return { ...g, coordinates: vertex(g.coordinates) }
      case 'MultiPoint':
      case 'LineString':
        return { ...g, coordinates: g.coordinates.map(vertex) }
      case 'MultiLineString':
      case 'Polygon':
        return { ...g, coordinates: g.coordinates.map((r) => r.map(vertex)) }
      case 'MultiPolygon':
        return { ...g, coordinates: g.coordinates.map((p) => p.map((r) => r.map(vertex))) }
      default:
        throw Error('Choose one geometry family for a map plate.')
    }
  }
  const key = layer.key.map((k) => {
    const fill = color(k.color)?.formatHex()
    if (!fill) throw Error('Choose a valid colour for each printed class.')
    return { ...k, color: fill }
  })
  const planar = geoPath()
  const reader = new GeoJSONReader(new GeometryFactory())
  const features = layer.features.map((f, i) => {
    const geometry = shape(f.geometry)
    const value = labelField ? f.properties?.[labelField] : null
    const label = typeof value === 'number' || typeof value === 'string' ? String(value).trim() : ''
    const anchor =
      label && layer.geometry !== 'point' && i < 2500
        ? (layer.geometry === 'fill' ? InteriorPointArea : InteriorPointLine).getInteriorPoint(reader.read(geometry))
        : undefined
    return { geometry, bounds: planar.bounds(geometry), label, anchor, k: key[layer.indices[i]] }
  })
  return { geometry: layer.geometry, features, key, name: layer.name }
}
type Prepared = ReturnType<typeof prepare>

// Qt's SVG Tiny reader ignores clipPath and truncates very long paths. Clip
// geometries in page coordinates, retaining all exterior rings and holes.
function geometryPath(screen: Screen) {
  const transform = geoTransform({
    point(x, y) {
      this.stream.point(...project(screen, x, y))
    },
  })
  function clipped(x: number, y: number, w: number, h: number) {
    const clip = geoClipRectangle(x, y, x + w, y + h)
    const draw = geoPath({ stream: (s) => transform.stream(clip(s)) })
    return function render(g: GeoJSON.Geometry, depth = 0): string {
      const d = draw(g) ?? ''
      if (d.length < 14000 || (d.match(/[MLZ]/g)?.length ?? 0) < 14000) return d
      if (depth >= 12) throw Error('Simplify the geometry for a map plate.')
      const u = w >= h ? w / 2 : 0,
        v = w >= h ? 0 : h / 2
      return [clipped(x, y, w - u, h - v), clipped(x + u, y + v, w - u, h - v)].map((fn) => fn(g, depth + 1)).join('|')
    }
  }
  return clipped(0, 0, screen.w, screen.h)
}

function shade(relief: Relief, epsg: number) {
  if (relief.epsg !== epsg) throw Error(`Use a hillshade in EPSG:${epsg}.`)
  if (!relief.url.startsWith(png)) throw Error('Choose a grayscale hillshade.')
  // This PNG comes exclusively from the local, pixel-limited GeoTIFF reader.
  inspect(relief.url)
  const source = decode(Uint8Array.from(atob(relief.url.slice(png.length)), (c) => c.charCodeAt(0)))
  const [w, s, e, n] = relief.bounds
  if (source.channels !== 1 || source.depth !== 8 || !(e > w && n > s))
    throw Error('Choose an 8-bit grayscale hillshade.')
  const dx = (e - w) / source.width,
    dy = (n - s) / source.height
  return ({ extent: [left, bottom, right, top], scale }: Screen) => {
    const x0 = clamp(Math.floor((left - w) / dx), 0, source.width)
    const y0 = clamp(Math.floor((n - top) / dy), 0, source.height)
    const width = clamp(Math.ceil((right - w) / dx), 0, source.width) - x0
    const height = clamp(Math.ceil((n - bottom) / dy), 0, source.height) - y0
    if (!width || !height) return ''
    const data = new Uint8Array(width * height)
    for (let y = 0; y < height; y++) {
      const i = x0 + (y + y0) * source.width
      data.set(source.data.subarray(i, i + width), y * width)
    }
    const bytes = encode({ width, height, channels: 1, data })
    let raw = ''
    for (let i = 0; i < bytes.length; i += 16384) raw += String.fromCharCode(...bytes.subarray(i, i + 16384))
    return `<image x="${num((w + x0 * dx - left) / scale)}" y="${num((top - n + y0 * dy) / scale)}" width="${num((width * dx) / scale)}" height="${num((height * dy) / scale)}" preserveAspectRatio="none" xlink:href="${png + btoa(raw)}"/>`
  }
}

function axisLabels(screen: Screen, crs: ReturnType<typeof metres>) {
  const {
    w,
    h,
    extent: [left, bottom, right, top],
  } = screen
  const parts: string[] = []
  for (const lat of [false, true]) {
    for (const side of lat ? [left] : [top, bottom]) {
      const degrees = (p: number) => crs.inverse((lat ? [side, p] : [p, side]) as XY)[Number(lat)]
      const min = lat ? bottom : left,
        max = lat ? top : right
      const values = ticks(degrees(min), degrees(max), lat ? 3 : 4)
      const step = values.length > 1 ? values[1] - values[0] : 1
      for (const value of values) {
        let lo = min,
          hi = max
        for (let j = 0; j < 32; j++) {
          const mid = (lo + hi) / 2
          if (degrees(mid) < value) lo = mid
          else hi = mid
        }
        const minutes = Math.round(Math.abs(value) * 60)
        const dir = lat ? (value < 0 ? 'S' : 'N') : value < 0 ? 'W' : 'E'
        const label =
          (Math.abs(Math.abs(value) * 60 - minutes) < 1e-8
            ? `${Math.floor(minutes / 60)}°${minutes % 60 ? (minutes % 60) + '′' : ''}`
            : `${+Math.abs(value).toFixed(Math.min(10, Math.max(1, 1 - Math.floor(Math.log10(step)))))}°`) + dir
        const p = ((lo - min) / (max - min)) * (lat ? h : w)
        const size = Math.min(22, (lat ? h : w) / Math.max(2, values.length) / (pxWidth(label, 1) + 0.75))
        const half = pxWidth(label, size) / 2
        if (p < half || p > (lat ? h : w) - half) continue
        parts.push(
          lat
            ? word(0, 0, label, num(size), 'middle', false, `transform="translate(-9 ${num(h - p)}) rotate(-90)"`)
            : word(p, side === top ? -9 : h + 25, label, num(size)),
        )
      }
    }
  }
  return parts.join('')
}

function keyBox(layers: Prepared[], w: number) {
  const entries = layers.flatMap((l) =>
    l.key.map((k) => ({ ...k, geometry: l.geometry, label: l.key.length === 1 ? l.name : k.label })),
  )
  const max = Math.max(...entries.map((k) => pxWidth(k.label, 1)))
  const columns = Math.min(entries.length, 3, Math.max(1, Math.floor((w - 28) / (48 + max * 19))))
  const rows = Math.ceil(entries.length / columns)
  const cell = Math.min((w - 28) / columns, Math.max(200, 55 + max * 22))
  const size = Math.min(22, (cell - 56) / max)
  if (size < 14 || rows > 8) throw Error('Use shorter legend entries or fewer classes for the overview.')
  const title = layers.find((l) => l.key.length > 1)?.name
  const offset = title ? 32 : 0
  const height = rows * 31 + 14 + offset
  const body = [box(0, 0, columns * cell, height, paper, ink, 1.8)]
  if (title) body.push(word(12, 27, title, num(Math.min(22, (columns * cell - 22) / pxWidth(title, 1))), 'start', true))
  for (const [i, k] of entries.entries()) {
    const x = Math.floor(i / rows) * cell + 12,
      y = 22 + offset + (i % rows) * 31
    body.push(
      k.geometry === 'point'
        ? dot(x + 13, y, Math.min(12, symbolSize(k) * 4), k.color, ink)
        : k.geometry === 'line'
          ? path(`M${x} ${y}h27`, k.color, symbolSize(k, true) * 8)
          : box(x, y - 10, 27, 20, k.color, ink),
      word(x + 38, y + size * 0.36, k.label, num(size), 'start'),
    )
  }
  return { height, body: body.join('') }
}

function scale(screen: Screen, big: boolean) {
  const step = scaleBarFor(screen.scale, big ? 93 : 135)!
  const n = big ? 3 : 1
  const label = (i: number) => {
    const km = step.meters >= 1000
    return `${+((i * step.meters) / (km ? 1000 : 1)).toPrecision(4)}${i === n ? (km ? ' km' : ' m') : ''}`
  }
  const parts = []
  if (big) {
    for (let i = 0; i <= n; i++) {
      const x = 20 + i * step.pixels
      if (i < n) parts.push(box(x, screen.h - 48, step.pixels, 16, i === 1 ? paper : ink, ink, 1.7))
      parts.push(
        word(
          x,
          screen.h - 61,
          label(i),
          num(Math.min(22, (step.pixels * 1.8) / label(i).length)),
          'middle',
          false,
          halo,
        ),
      )
    }
  } else {
    const x = step.pixels + 16,
      y = screen.h - 18
    const d = `M16 ${y - 10}V${y}H${num(x)}v-10`
    parts.push(path(d, paper, 6), path(d, ink, 2.5), word(16, y - 16, step.label, 18, 'start', false, halo))
  }
  return { body: parts.join(''), metres: step.meters * n }
}

function north(screen: Screen, crs: ReturnType<typeof metres>, big: boolean, offset: number) {
  const size = big ? 1 : 0.59
  const x = screen.w - 49 * size - offset,
    y = 94 * size
  const e = screen.extent[0] + x * screen.scale,
    n = screen.extent[3] - y * screen.scale
  const [lon, lat] = crs.inverse([e, n] as XY)
  const [u, v] = crs.forward([lon, lat + 0.0001] as XY)
  const angle = (Math.atan2(u - e, v - n) * 180) / Math.PI
  return `<g transform="translate(${num(x)} ${num(y)}) scale(${size}) rotate(${num(angle)})">${word(0, -49, 'N', 32, 'middle', false, halo)}${path('M0 -39L9 -9L39 0L9 9L0 39L-9 9L-39 0L-9 -9Z', ink, 3.8, paper)}</g>`
}

type Locator = { x: number; y: number; w: number; h: number; tags: string[] }
function artwork(
  screen: Screen,
  layers: Prepared[],
  crs: ReturnType<typeof metres>,
  id: string,
  key?: ReturnType<typeof keyBox>,
  background?: ReturnType<typeof shade>,
  locators: Locator[] = [],
) {
  const {
    w,
    h,
    extent: [left, bottom, right, top],
  } = screen
  const overview = !!key
  const image = background?.(screen)
  if (overview && background && !image) throw Error('The hillshade lies outside the overview.')
  const draw = geometryPath(screen)
  const content = [box(0, 0, w, h, '#f3f3f3', 'none'), image ?? '']
  const occupied: Bounds[] = []
  const candidate: { px: number; py: number; text: string }[] = []
  const free = (x: number, y: number, width: number, height: number) =>
    !occupied.some(([l, t, r, b]) => x < r && x + width > l && y < b && y + height > t)
  const labels: string[] = []
  const labelled = (x: number, y: number, label: string) => {
    const size = overview ? 23 : 19
    const width = pxWidth(label, size)
    if (!label || width > w * 0.45 || labels.length >= 100) return
    for (const [dx, dy] of [
      [12, -6],
      [-width - 12, -6],
      [12, size + 6],
      [-width - 12, size + 6],
    ]) {
      const x0 = x + dx,
        y0 = y + dy - size,
        x1 = x0 + width,
        y1 = y + dy + 5
      if (x0 < 3 || y0 < 3 || x1 > w - 3 || y1 > h - 3 || !free(x0, y0, x1 - x0, y1 - y0)) continue
      occupied.push([x0, y0, x1, y1])
      labels.push(word(x0, y + dy, label, size, 'start', false, halo))
      break
    }
  }
  for (const layer of layers)
    for (const {
      geometry: g,
      bounds: [[x0, y0], [x1, y1]],
      k,
      label,
      anchor,
    } of layer.features) {
      if (x0 > right || x1 < left || y0 > top || y1 < bottom) continue
      if (g.type === 'Point' || g.type === 'MultiPoint') {
        for (const [x, y] of g.type === 'Point' ? [g.coordinates] : g.coordinates) {
          const [px, py] = project(screen, x, y)
          const radius = Math.min(15, symbolSize(k) * 4)
          if (px < 0 || py < 0 || px > w || py > h) continue
          content.push(dot(px, py, num(radius), k.color, markerOutline(k.color), 1.8))
          if (occupied.length < 2500) occupied.push([px - radius, py - radius, px + radius, py + radius])
          if (label && candidate.length < 2500) candidate.push({ px, py, text: label })
        }
      } else {
        if (anchor) {
          const [px, py] = project(screen, anchor.x, anchor.y)
          if (px >= 0 && py >= 0 && px <= w && py <= h) candidate.push({ px, py, text: label })
        }
        const fill = layer.geometry === 'fill'
        for (const d of draw(g).split('|'))
          if (d)
            content.push(
              path(
                d,
                k.color,
                fill ? 0.68 : symbolSize(k, true) * 8,
                fill ? k.color : 'none',
                'stroke-linejoin="round"',
              ),
            )
      }
    }
  const ruler = scale(screen, overview)
  const nw = overview ? 100 : 59,
    nh = overview ? 140 : 82
  const northOffset = [0, nw, 2 * nw].find((dx) => free(w - nw - dx, 0, nw, nh)) ?? 0
  const scaleOffset = overview ? 0 : ([0, w - 166].find((dx) => free(dx, h - 56, 166, 56)) ?? 0)
  occupied.push(
    [w - nw - northOffset, 0, w - northOffset, nh],
    [0, 0, 62, 58],
    [0, h - (key ? key.height + 95 : 54), w, h],
  )
  for (const { x, y, w: dx, h: dy, tags } of locators) {
    const d = `M${num(x)} ${num(y)}h${num(dx)}v${num(dy)}h-${num(dx)}Z`
    const tag = tags.join('·')
    const width = pxWidth(tag, 21) + 12
    const [lx, ly] = [
      [x + 2, y + 2],
      [x + dx - width - 2, y + 2],
      [x + 2, y + dy - 32],
      [x + dx - width - 2, y + dy - 32],
    ].find(([l, t]) => free(l, t, width, 30)) ?? [x + 2, y + 2]
    occupied.push([lx, ly, lx + width, ly + 30])
    content.push(
      path(d, paper, 3.5),
      path(d, ink, 1.8, 'none', 'stroke-dasharray="10 6"'),
      box(lx, ly, width, 30, paper, 'none'),
      word(lx + width / 2, ly + 23, tag, 21, 'middle', true, 'fill="#111"'),
    )
  }
  for (const { px, py, text } of candidate) labelled(px, py, text)
  const body = [
    `<defs><clipPath id="${id}">${box(0, 0, w, h, paper, 'none')}</clipPath></defs><g clip-path="url(#${id})">`,
    ...content,
    ...labels,
    '</g>',
    north(screen, crs, overview, northOffset),
    `<g transform="translate(${num(scaleOffset)} 0)">${ruler.body}</g>`,
    key ? `<g transform="translate(14 ${h - key.height - 90})">${key.body}</g>${axisLabels(screen, crs)}` : '',
    box(0, 0, w, h, 'none', ink, 2.5),
  ]
  return { body: body.join(''), scaleBarMetres: ruler.metres }
}

// Choose actual vertices near each quadrant. Prefer separated sites, falling
// back to a closer view of a repeated location on sparse layers.
function focus(
  sites: XY[],
  previous: XY[],
  i: number,
  overview: Screen,
  w: number,
  h: number,
  clearance: number,
): Screen {
  const {
    extent: [left, edge, right, top],
    scale,
  } = overview
  const bottom = edge + clearance * scale
  const tx = left + (right - left) * (i % 2 ? 0.75 : 0.25),
    ty = top - (top - bottom) * (i < 2 ? 0.25 : 0.75)
  const radius = Math.min(right - left, top - bottom) * 0.175
  let best = sites[0],
    score = Infinity
  for (const p of sites) {
    const near = previous.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < radius)
    const d = Math.hypot(p[0] - tx, p[1] - ty) + (near ? 2 * (right - left + top - bottom) : 0)
    if (d < score) {
      score = d
      best = p
    }
  }
  const repeats = previous.filter((q) => Math.hypot(q[0] - best[0], q[1] - best[1]) < radius * 0.35).length
  previous.push(best)
  const z = scale / 2 ** (1 + repeats),
    dx = (z * w) / 2,
    dy = (z * h) / 2
  const pad = 4 * scale
  const cx = clamp(best[0], left + dx + pad, right - dx - pad),
    cy = clamp(best[1], bottom + dy + pad, top - dy - pad)
  return { w, h, scale: z, extent: [cx - dx, cy - dy, cx + dx, cy + dy] }
}

function caption(text: string, w: number, h: number) {
  if (!text) return { height: 0, body: '' }
  const lines = ['']
  const size = w > 500 ? 22 : 18
  for (const c of text) {
    if (pxWidth(lines[lines.length - 1] + c, size) > w - 28) {
      const prior = lines[lines.length - 1],
        split = prior.lastIndexOf(' ') + 1
      if (split > prior.length * 0.4) {
        lines[lines.length - 1] = prior.slice(0, split).trim()
        lines.push(prior.slice(split))
      } else lines.push('')
    }
    lines[lines.length - 1] += c
  }
  if (lines.length > 3) throw Error('Use a shorter caption for this panel.')
  const height = lines.length * (size + 5) + 10
  return {
    height,
    body: lines.map((line, i) => word(w / 2, h - height + size + 5 + i * (size + 5), line.trim(), size)).join(''),
  }
}

function picture(slot: Slot, w: number, h: number) {
  const { width, height } = slot.info!
  const scale = Math.min(w / width, h / height)
  const rw = width * scale,
    rh = height * scale
  return (
    box(0, 0, w, h, '#f3f3f3', 'none') +
    `<image x="${num((w - rw) / 2)}" y="${num((h - rh) / 2)}" width="${num(rw)}" height="${num(rh)}" preserveAspectRatio="xMidYMid meet" xlink:href="${slot.url}"/>`
  )
}

/** A projected overview with four linked details and up to two unregistered field photos. */
export function plate(a: Analysis, media: PlateMedia = {}, relief?: Relief): Illustration {
  const { slots, credit } = panels(media)
  const photos = slots.slice(4).filter((s) => s.info)
  const crs = metres(a.epsg)
  const sites: XY[] = [],
    previous: XY[] = []
  const layers = panelLayers(a)
    .reverse()
    .map((l) => {
      if (l.kind !== 'vector') throw Error('Use a vector layer for the overview and detail maps.')
      return prepare(
        l,
        crs,
        l === a.context ? a.options.contextLabelField : l.labelField,
        l === a.result ? sites : undefined,
      )
    })
  if (!sites.length) throw Error('Choose a layer with mapped features for this plate.')
  const background = relief ? shade(relief, a.epsg) : undefined
  const w = 855,
    h = 816
  const key = keyBox(layers, w)
  const frame = fitExtent(a.bounds, w, h - key.height - 107)
  const [left, , right, top] = frame.extent
  const overview: Screen = { w, h, scale: frame.scale, extent: [left, top - h * frame.scale, right, top] }
  const locators: Locator[] = []
  const detail: string[] = []
  const records = []
  for (const slot of slots.slice(0, 4)) {
    const i = slot.index,
      tag = String(i + 1)
    const width = 360,
      height = 382
    const note = caption(slot.caption, width, height)
    detail.push(`<g transform="translate(${951 + 380 * (i % 2)} ${57 + 394 * Math.floor(i / 2)})">`)
    if (slot.info) {
      detail.push(picture(slot, width, height - note.height))
      records.push({ panel: 'b' + tag, kind: 'image', caption: slot.caption, ...slot.info })
    } else {
      const screen = focus(sites, previous, i, overview, width, height - note.height, key.height + 98)
      const map = artwork(screen, layers, crs, 'detail' + tag, undefined, background)
      detail.push(map.body)
      const [e, , , n] = screen.extent
      const [x, y] = project(overview, e, n)
      const factor = screen.scale / overview.scale
      const prior = locators.find(
        (r) => x >= r.x && y >= r.y && x + width * factor <= r.x + r.w && y + screen.h * factor <= r.y + r.h,
      )
      if (prior) prior.tags.push(tag)
      else locators.push({ x, y, w: width * factor, h: screen.h * factor, tags: [tag] })
      records.push({
        panel: 'b' + tag,
        kind: 'map',
        caption: slot.caption,
        extent: screen.extent,
        scaleBarMetres: map.scaleBarMetres,
      })
    }
    detail.push(
      note.body,
      box(0, 0, width, height, 'none', ink, 2.5),
      word(14, 29, tag, 23, 'start', true, halo),
      '</g>',
    )
  }
  const main = artwork(overview, layers, crs, 'overview', key, background, locators)
  const body = [`<g transform="translate(36 40)">${main.body}${word(22, 47, 'a', 43, 'start', false, halo)}</g>`]
  body.push(
    path('M926 36H1709V852H926Z', ink, 4, 'none', 'stroke-dasharray="18 12"'),
    ...detail,
    box(921, 15, 40, 45, paper, ink, 2.2),
    word(941, 50, 'b', 36),
  )
  for (const [i, slot] of photos.entries()) {
    const width = photos.length === 2 ? 831 : 1674,
      height = 555
    const note = caption(slot.caption, width, height)
    const tag = i ? 'd' : 'c'
    body.push(
      `<g transform="translate(${35 + i * 843} 896)">`,
      picture(slot, width, height - note.height),
      note.body,
      box(0, 0, width, height, 'none', ink, 2),
      word(19, 47, tag, 43, 'start', false, halo),
      '</g>',
    )
    records.push({ panel: tag, kind: 'photo', caption: slot.caption, ...slot.info })
  }
  const note = [
    `Overview (a) and detail panels (b). Coordinates in WGS 84. Distances in EPSG:${a.epsg}.`,
    previous.length
      ? 'Numbered outlines locate zooms selected from mapped vertices. Sparse sites can appear at multiple scales.'
      : '',
    relief ? `Hillshade by ${relief.name}.` : '',
    credit
      ? `Supplied images by ${credit}. Original image files are embedded, including metadata. No scale or georeferencing is inferred for them.`
      : '',
    a.provenance.context ? `Context by ${a.provenance.context.credit}.` : '',
  ]
    .filter(Boolean)
    .join(' ')
  return canvas(
    'plate',
    a.options.title,
    a.options.credit,
    note,
    170,
    1728,
    photos.length ? 1472 : 887,
    body.join(''),
    {
      epsg: a.epsg,
      extent: overview.extent,
      scaleBarMetres: main.scaleBarMetres,
      panels: records,
      hillshade: relief?.name,
    },
  )
}
