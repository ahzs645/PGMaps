/** A diagram of the effective cuts in one alternative. The extent includes the full
 * saved alignments. Only projected numbers enter the drawing, never user text. */
import { insidePolygons, planarBounds, planarFromGeoJson, type XY } from '@/lib/forestry/routeCard/geometry'
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { ReportFacts } from './report'

const WIDTH = 1500
/** Under the drawing: the scale, then the legend. */
const FOOT = 110
/** The drawing is as tall as its blocks need, within these, so blocks strung north to south are not tiny. */
const DRAWING = { least: 465, most: 900 }
const WATER = '#2f7fc1'
const ROADS = '#8a7a63'
const project = ([lng, lat]: XY) => lngLatToAlbers(lng, lat)

/** The size a diagram was drawn at. */
export const diagramSize = (svg: string) => {
  const [, width, height] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)!.map(Number)
  return { width, height }
}

export function overviewSvg(facts: ReportFacts, id: string) {
  const cuts = facts.blocks.flatMap(({ number, entries }) => {
    const row = entries.find((s) => s.id === id)
    if (!row?.active) return []
    const area = planarFromGeoJson(row.active.geometry, project)
    const road = row.kept.find((n) => n.tool === 'road-design')?.road
    const line = road ? planarFromGeoJson(road.geometry, project) : null
    if (area?.kind !== 'polygon' || (road && line?.kind !== 'line'))
      throw Error('Check the geometry or turn off the footprint diagram.')
    return [{ number, area, road: line?.kind === 'line' ? line : undefined, ground: row.ground }]
  })
  if (!cuts.length) return
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity
  for (const cut of cuts)
    for (const feature of [cut.area, cut.road]) {
      if (!feature) continue
      const [w, s, e, n] = planarBounds(feature)
      west = Math.min(west, w)
      south = Math.min(south, s)
      east = Math.max(east, e)
      north = Math.max(north, n)
    }
  // Keep context local to the cuts and alignments. A distant disturbance
  // must not shrink the proposal or move the centre of the diagram.
  const mapped = {
    streams: cuts.flatMap((c) => c.ground?.streams ?? []),
    ponds: cuts.flatMap((c) => c.ground?.ponds ?? []),
    roads: cuts.flatMap((c) => c.ground?.roads ?? []),
  }
  if (facts.surroundings?.length || mapped.streams.length || mapped.ponds.length || mapped.roads.length) {
    const margin = Math.min(500, Math.max(100, 0.45 * Math.max(east - west, north - south)))
    west -= margin
    east += margin
    north += margin
    south -= margin
  }
  const width = WIDTH
  const [across, up] = [Math.max(east - west, 1), Math.max(north - south, 1)]
  const drawn = Math.round(Math.min(DRAWING.most, Math.max(DRAWING.least, (up / across) * (width - 140) + 88)))
  const scale = Math.min((width - 140) / across, (drawn - 88) / up)
  const x = (value: number) => width / 2 + (value - (west + east) / 2) * scale
  const y = (value: number) => drawn / 2 - (value - (north + south) / 2) * scale
  const path = (line: XY[]) => 'M' + line.map(([e, n]) => x(e).toFixed(1) + ',' + y(n).toFixed(1)).join('L')
  const inView = (w: number, s: number, e: number, n: number) =>
    x(e) >= 0 && x(w) <= width && y(s) >= 0 && y(n) <= drawn
  const areas = (shapes: readonly (GeoJSON.Polygon | GeoJSON.MultiPolygon)[]) =>
    shapes.flatMap((shape) => {
      const area = planarFromGeoJson(shape, project)
      if (area?.kind !== 'polygon' || !inView(...planarBounds(area))) return []
      return area.polygons.map(
        (rings) => '<path d="' + rings.map((r) => path(r) + 'Z').join('') + '" fill-rule="evenodd"/>',
      )
    })
  // Two blocks near each other each keep the lines round them, so a line can come twice.
  const lines = (found: readonly GeoJSON.Position[][]) => [
    ...new Set(
      found.flatMap((line) => {
        const at = line.map((p) => project([p[0], p[1]]))
        return at.some(([e, n]) => inView(e, n, e, n)) ? ['<path d="' + path(at) + '"/>'] : []
      }),
    ),
  ]
  const context = areas((facts.surroundings ?? []).map((d) => d.geometry))
  const ponds = [...new Set(areas(mapped.ponds))]
  const streams = lines(mapped.streams)
  const mappedRoads = lines(mapped.roads)
  const fill: string[] = [],
    roads: string[] = [],
    labels: string[] = []
  const positions: XY[] = []
  for (const cut of cuts) {
    for (const rings of cut.area.polygons) {
      fill.push(
        '<path d="' +
          rings.map((r) => path(r) + 'Z').join('') +
          '" fill="#82c8af" fill-opacity=".64" fill-rule="evenodd" stroke="#125e51" stroke-width="5"/>',
      )
    }
    for (const line of cut.road?.lines ?? []) {
      roads.push(
        '<path d="' +
          path(line) +
          '" stroke="#fff" stroke-width="14"/><path d="' +
          path(line) +
          '" stroke="#b44916" stroke-width="9" stroke-dasharray="23 11"/>',
      )
    }
    // A bounding-box centre can be in a reserve, in a gap or under another
    // number. Try a few interior points before omitting the label.
    const [w, s, e, n] = planarBounds(cut.area)
    const offsets = [0.5, 0.25, 0.75]
    const anchor = offsets
      .flatMap((v) => offsets.map((u): XY => [w + u * (e - w), s + v * (n - s)]))
      .find(
        (point) =>
          insidePolygons(cut.area.polygons, point) &&
          !positions.some(([a, b]) => Math.abs(x(point[0]) - a) < 86 && Math.abs(y(point[1]) - b) < 62),
      )
    if (!anchor) continue
    const cx = x(anchor[0]),
      cy = y(anchor[1])
    positions.push([cx, cy])
    labels.push(
      '<text x="' +
        cx +
        '" y="' +
        (cy + 11) +
        '" text-anchor="middle" font-size="34" font-weight="bold" stroke="white" stroke-width="8" paint-order="stroke" fill="#153c36">' +
        cut.number +
        '</text>',
    )
  }
  const key: [string, string][] = [
    ['<rect width="34" height="20" y="-18" fill="#82c8af" stroke="#125e51" stroke-width="4"/>', 'Scheduled cut'],
  ]
  if (context.length)
    key.push([
      '<rect width="34" height="20" y="-18" fill="#c6d0d3" stroke="#788991" stroke-width="2"/>',
      'Earlier openings and fires',
    ])
  const swatch = (color: string, width: number, dash = '') =>
    `<path d="M0 -8h34" stroke="${color}" stroke-width="${width}"${dash}/>`
  if (streams.length || ponds.length) key.push([swatch(WATER, 5), 'Streams, rivers, wetlands and lakes'])
  if (mappedRoads.length) key.push([swatch(ROADS, 5), 'Mapped roads'])
  if (roads.length) key.push([swatch('#b44916', 9, ' stroke-dasharray="14 6"'), 'Road for this block'])
  let along = 32
  const legend = key.map(([mark, label]) => {
    const at = along
    along += 46 + label.length * 12 + 34
    return `<g transform="translate(${at} ${drawn + 88})">${mark}<text x="46">${label}</text></g>`
  })
  const target = 240 / scale
  const magnitude = 10 ** Math.floor(Math.log10(target))
  const length = ([5, 2, 1].find((n) => n * magnitude <= target) ?? 1) * magnitude
  const distance = length >= 1000 ? length / 1000 + ' km' : Number(length.toPrecision(3)) + ' m'
  const centre = Math.round((west + east) / 2) + ' E  /  ' + Math.round((north + south) / 2) + ' N'
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${drawn + FOOT}" width="${width}" height="${drawn + FOOT}" font-family="Arial, sans-serif" font-size="25" fill="#203a38">` +
    `<rect width="${width}" height="${drawn + FOOT}" fill="#f0f5f3"/><g fill="none" stroke-linejoin="round">` +
    `<clipPath id="extent"><rect width="${width}" height="${drawn}"/></clipPath>` +
    '<g clip-path="url(#extent)" fill="#c6d0d3" stroke="#788991" stroke-width="2">' +
    context.join('') +
    '</g>' +
    '<g clip-path="url(#extent)" fill="#b9d6ec" stroke="' +
    WATER +
    '" stroke-width="2">' +
    ponds.join('') +
    '</g>' +
    '<g clip-path="url(#extent)" stroke="' +
    ROADS +
    '" stroke-width="4">' +
    mappedRoads.join('') +
    '</g>' +
    fill.join('') +
    // Over the block, where a stream matters most.
    '<g clip-path="url(#extent)" stroke="' +
    WATER +
    '" stroke-width="4">' +
    streams.join('') +
    '</g>' +
    roads.join('') +
    '</g>' +
    labels.join('') +
    '<g transform="translate(1447 55)"><text text-anchor="middle" y="-9" font-weight="bold">N</text><path d="M0 4L16 48L0 38L-16 48Z"/></g>' +
    `<path stroke="#203a38" stroke-width="5" fill="none" d="M32 ${drawn + 12}v13h` +
    (length * scale).toFixed(1) +
    'v-13"/>' +
    '<text x="' +
    (52 + length * scale) +
    `" y="${drawn + 31}">` +
    distance +
    `</text><text x="1464" y="${drawn + 31}" text-anchor="end">Centre  ·  ` +
    centre +
    ' m</text>' +
    legend.join('') +
    '</svg>'
  )
}
