/** A diagram of the effective cuts in one alternative. The extent includes the full
 * saved alignments. Only projected numbers enter the drawing, never user text. */
import { insidePolygons, planarBounds, planarFromGeoJson, type XY } from '@/lib/forestry/routeCard/geometry'
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { ReportFacts } from './report'

export const diagramSize = { width: 1500, height: 525 }
const project = ([lng, lat]: XY) => lngLatToAlbers(lng, lat)

export function overviewSvg(facts: ReportFacts, id: string) {
  const cuts = facts.blocks.flatMap(({ number, entries }) => {
    const row = entries.find((s) => s.id === id)
    if (!row?.active) return []
    const area = planarFromGeoJson(row.active.geometry, project)
    const road = row.kept.find((n) => n.tool === 'road-design')?.road
    const line = road ? planarFromGeoJson(road.geometry, project) : null
    if (area?.kind !== 'polygon' || (road && line?.kind !== 'line'))
      throw Error('Check the geometry or turn off the footprint diagram.')
    return [{ number, area, road: line?.kind === 'line' ? line : undefined }]
  })
  if (!cuts.length) return
  const { width, height } = diagramSize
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
  if (facts.surroundings?.length) {
    const margin = Math.min(500, Math.max(100, 0.45 * Math.max(east - west, north - south)))
    west -= margin
    east += margin
    north += margin
    south -= margin
  }
  // Keep a strip at the foot for the scale and centre coordinates.
  const scale = Math.min((width - 140) / Math.max(east - west, 1), (height - 148) / Math.max(north - south, 1))
  const x = (value: number) => width / 2 + (value - (west + east) / 2) * scale
  const y = (value: number) => (height - 60) / 2 - (value - (north + south) / 2) * scale
  const path = (line: XY[]) => 'M' + line.map(([e, n]) => x(e).toFixed(1) + ',' + y(n).toFixed(1)).join('L')
  const context: string[] = []
  for (const { geometry } of facts.surroundings ?? []) {
    const past = planarFromGeoJson(geometry, project)
    if (past?.kind !== 'polygon') continue
    const [w, s, e, n] = planarBounds(past)
    if (x(e) < 0 || x(w) > width || y(s) < 0 || y(n) > height - 60) continue
    for (const rings of past.polygons) {
      context.push('<path d="' + rings.map((r) => path(r) + 'Z').join('') + '" fill-rule="evenodd"/>')
    }
  }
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
  const target = 240 / scale
  const magnitude = 10 ** Math.floor(Math.log10(target))
  const length = ([5, 2, 1].find((n) => n * magnitude <= target) ?? 1) * magnitude
  const distance = length >= 1000 ? length / 1000 + ' km' : Number(length.toPrecision(3)) + ' m'
  const centre = Math.round((west + east) / 2) + ' E  /  ' + Math.round((north + south) / 2) + ' N'
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 525" width="1500" height="525" font-family="Arial, sans-serif" font-size="25" fill="#203a38">' +
    '<rect width="1500" height="525" fill="#f0f5f3"/><g fill="none" stroke-linejoin="round">' +
    '<clipPath id="extent"><rect width="1500" height="465"/></clipPath>' +
    '<g clip-path="url(#extent)" fill="#c6d0d3" stroke="#788991" stroke-width="2">' +
    context.join('') +
    '</g>' +
    fill.join('') +
    roads.join('') +
    '</g>' +
    labels.join('') +
    '<g transform="translate(1447 55)"><text text-anchor="middle" y="-9" font-weight="bold">N</text><path d="M0 4L16 48L0 38L-16 48Z"/></g>' +
    '<path stroke="#203a38" stroke-width="5" fill="none" d="M32 477v13h' +
    (length * scale).toFixed(1) +
    'v-13"/>' +
    '<text x="' +
    (52 + length * scale) +
    '" y="496">' +
    distance +
    '</text><text x="1464" y="496" text-anchor="end">Centre  ·  ' +
    centre +
    ' m</text></svg>'
  )
}
