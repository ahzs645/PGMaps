import { geoPath, geoTransform, tickStep } from 'd3'
import type { Analysis, MapLayer, Vector } from '../analysis'
import { type Bounds, type XY, metres } from '../projection'
import { xml } from '../xml'
import { STUDIES, type Study } from '../designs'

export interface Illustration {
  svg: string
  width: number
  height: number
  note: string
  statistics?: Record<string, unknown>
}
export function num(x: number) {
  if (!Number.isFinite(x)) throw Error('Non-finite plot coordinates. Check the data range.')
  return +x.toFixed(4)
}
export function word(x: number, y: number, value: string, pt: number, anchor = 'middle', bold = false, extra = '') {
  return `<text x="${num(x)}" y="${num(y)}" text-anchor="${anchor}" font-size="${pt}" font-weight="${bold ? 700 : 400}" ${extra}>${xml(value)}</text>`
}
export function dot(x: number, y: number, r: number, color: string, edge = 'none', width = 0.5) {
  return `<circle cx="${num(x)}" cy="${num(y)}" r="${r}" fill="${xml(color)}" stroke="${xml(edge)}" stroke-width="${width}"/>`
}
export function box(x: number, y: number, w: number, h: number, color = 'none', stroke = '#000', size = 0.75) {
  return `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" fill="${xml(color)}" stroke="${xml(stroke)}" stroke-width="${size}"/>`
}
export function path(d: string, stroke: string, size: number, fill = 'none', extra = '') {
  return `<path d="${d}" stroke="${xml(stroke)}" stroke-width="${num(size)}" fill="${xml(fill)}" fill-rule="evenodd" ${extra}/>`
}
export function canvas(
  study: Study,
  title: string,
  credit: string,
  note: string,
  width: number,
  w: number,
  h: number,
  body: string,
  statistics?: Record<string, unknown>,
): Illustration {
  const { citation, doi } = STUDIES[study]
  const height = num((width * h) / w)
  const description = `${note} Source: ${credit.replace(/[.。]+$/, '')}. Graphic adapted from ${citation}, https://doi.org/${doi}.`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}mm" height="${height}mm" viewBox="0 0 ${w} ${h}" font-family="${study === 'ranks' ? 'DejaVu Serif, serif' : 'DejaVu Sans, Arial, sans-serif'}" role="img">
  <title>${xml(title)}</title><desc>${xml(description)}</desc>
  ${box(0, 0, w, h, 'white', 'none')}${body}</svg>`
  return { svg, width, height, note, statistics }
}
export function finiteValues(a: Analysis, key: string) {
  const layer = a.observations ?? a.result
  if (layer.kind !== 'vector') throw Error('The graph requires a vector source.')
  return layer.features
    .map((f) => f.properties?.[key])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
}
export type XYTransform = (lon: number, lat: number) => XY
export function geographicPath(point: XYTransform) {
  return geoPath(
    geoTransform({
      point(lon, lat) {
        this.stream.point(...point(lon, lat))
      },
    }),
  )
}
export function mapFrame([x1, y1, x2, y2]: Bounds, w: number, h: number, margin = 0.02) {
  const scale = Math.max((x2 - x1) / w, (y2 - y1) / h, 1e-10) / (1 - 2 * margin)
  const x = (e: number) => w / 2 + (e - (x1 + x2) / 2) / scale
  const y = (n: number) => h / 2 - (n - (y1 + y2) / 2) / scale
  return { x, y, scale }
}
export function projected(a: Analysis, w: number, h: number, margin = 0.02) {
  const { x, y, scale } = mapFrame(a.bounds, w, h, margin)
  const crs = metres(a.epsg)
  const point: XYTransform = (lon, lat) => {
    const [e, n] = crs.forward([lon, lat])
    return [x(e), y(n)]
  }
  return { x, y, scale, point, draw: geographicPath(point) }
}
export function polygonMarks(
  layer: MapLayer & Vector,
  draw: ReturnType<typeof geographicPath>,
  stroke: string,
  lineWidth: number,
) {
  const marks = layer.key.map(() => [] as string[])
  for (const [i, f] of layer.features.entries()) {
    const d = draw(f.geometry)
    if (d) marks[layer.indices[i]].push(d)
  }
  // Use separate paths for overlapping polygons. A shared even-odd fill would punch holes.
  return marks
    .map(
      (paths, i) =>
        `<g fill="${xml(layer.key[i].color)}" fill-rule="evenodd" stroke="${xml(stroke)}" stroke-width="${lineWidth}" stroke-linejoin="round">${paths.map((d) => `<path d="${d}"/>`).join('')}</g>`,
    )
    .join('')
}
export function niceRange(lo: number, hi: number, count: number) {
  if (lo === hi) {
    lo -= 0.001
    hi += 0.001
  }
  const dx = tickStep(lo, hi, count)
  if (!(dx > 0 && Number.isFinite(dx))) throw Error('Choose values spanning a finite range.')
  return [Math.floor(lo / dx) * dx, Math.ceil(hi / dx) * dx] as [number, number]
}
