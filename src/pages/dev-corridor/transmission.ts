import { createContext, useContext } from 'react'
import { distanceKm } from '@pgmaps/geo-toolkit/calculations'
import { powerGeometry, powerRoute, wireElevation, type Support } from '@pgmaps/geo-toolkit/calculations/power-lines'
import { route } from './mcbride'
import { conditions, colors, eventsFor, pgConditions, reading, timeSteps, type Point, type Condition } from './scenario'
import { study } from './surveys'

export type Vertex = [number, number, number]
export type Tint = [number, number, number, number]
export interface Beam {
  a: Vertex
  b: Vertex
  width: number
  tint: Tint
  index: number
}
export const supportName = (index: number) => 'T–' + String(index + 1).padStart(3, '0')
export const towerHeight = 44,
  sagMetres = 8

// The historic McBride centreline has no support inventory.
const mcLength = route.slice(1).reduce((km, point, i) => km + distanceKm(route[i], point), 0)
const count = Math.round(mcLength / 0.35)
export const spacingKm = mcLength / count
function simulatedSupports() {
  const samples: Support[] = []
  let walked = 0
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1],
      b = route[i],
      km = distanceKm(a, b)
    while (samples.length < count && spacingKm * samples.length < walked + km) {
      const t = (spacingKm * samples.length - walked) / km
      samples.push({
        point: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])],
        design: 'lattice',
        height: towerHeight,
        attachments: [
          [-8.6, 22],
          [8.6, 22],
          [-7.8, 29],
          [7.8, 29],
          [-6.8, 36],
          [6.8, 36],
          [-4, 44],
          [4, 44],
        ],
        sag: [8, 8, 8, 8, 8, 8, 5, 5],
      })
    }
    walked += km
  }
  samples.push({ ...samples[0], point: route[route.length - 1], sag: undefined })
  return samples
}

// Retain every mapped coordinate. Only the first five have LiDAR evidence.
// Average the two fitted attachment estimates where adjacent spans meet.
function mappedSupports(): Support[] {
  return study.nodes.map(({ point }, i) => {
    const check = study.checks[i]
    const height = check?.height ?? 31
    const next = study.nodes[i + 1]
    const distance = next ? distanceKm(point as Point, next.point as Point) * 1000 : 0
    const attachments: Point[] = [-12, 0, 12].map((x, j) => {
      const left = study.spans[i - 1]?.bands[j],
        right = study.spans[i]?.bands[j]
      const top = left && right ? (left.end + right.start) / 2 : (left?.end ?? right?.start)
      return [x, check && top != null ? top - check.ground : height - 6]
    })
    // Display estimate calibrated to the four scan fits. Never infer a rating.
    const sag = next ? attachments.map((_, j) => study.spans[i]?.bands[j].sag ?? 0.000087 * distance ** 2) : undefined
    return { point: point as Point, design: 'delta', height, attachments, sag }
  })
}
function corridor(id: string, inputs: Support[], sites: Condition[], center: Point, places: [string, Point][]) {
  const pg = id === 'prince-george'
  const path = powerRoute(inputs)
  const supports = path.map((p) => p.point)
  const nearestSupport = (point: Point) =>
    supports.reduce((nearest, p, i) => (distanceKm(point, p) < distanceKm(point, supports[nearest]) ? i : nearest), 0)
  function spanAlerts(hour: number) {
    const risks = new Map<number, Tint>()
    const lines: GeoJSON.FeatureCollection<GeoJSON.LineString> = { type: 'FeatureCollection', features: [] }
    for (const c of sites) {
      if (!c.spans) continue
      const { risk } = reading(c, hour)
      if (risk === 'Low') continue
      const [first, last] = c.spans
      const tint: Tint = risk === 'High' ? [255, 88, 59, 255] : [255, 180, 78, 250]
      for (let i = first - 1; i < last; i++) risks.set(i, tint)
      lines.features.push({
        type: 'Feature',
        properties: { color: colors[risk] },
        geometry: { type: 'LineString', coordinates: supports.slice(first - 1, last + 1) },
      })
    }
    return { risks, lines }
  }
  const states = timeSteps.map((_, step) => spanAlerts(step / 4))
  for (let i = 1; i < states.length; i++) {
    const a = states[i - 1].lines.features,
      b = states[i].lines.features
    if (
      a.length === b.length &&
      a.every(
        (f, j) =>
          f.properties?.color === b[j].properties?.color && f.geometry.coordinates[0] === b[j].geometry.coordinates[0],
      )
    )
      states[i] = states[i - 1]
  }
  const centreline: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { id }, geometry: { type: 'LineString', coordinates: pg ? supports : route } },
    ],
  }
  function lineModel(
    ground: (number | null)[],
    zoom: number,
    selected: number | null,
    risks: Map<number, Tint>,
    solidSelection = false,
  ): Beam[] {
    const scale =
      selected !== null && pg && zoom >= 13.5
        ? 1
        : Math.min(pg ? 3.2 : 10, Math.max(1, (pg ? 3.2 : 10) * 2 ** ((pg ? 12.6 : 11) - zoom)))
    const detailed = zoom >= 13.9
    const pieces = powerGeometry(path, ground, { scale, detailed, sections: detailed ? 24 : 8 })
    const lines = solidSelection ? pieces.filter((p) => p.index !== selected || p.part === 'wire') : pieces
    return lines.map(({ part, index, a, b }) => {
      const wire = part === 'wire'
      const risk = wire && risks.get(index)
      const tint: Tint =
        risk ||
        (wire
          ? [255, 247, 207, 205]
          : index === selected
            ? [255, 209, 88, 255]
            : part === 'insulator'
              ? [144, 212, 204, 255]
              : part === 'brace'
                ? [253, 230, 171, 185]
                : [255, 239, 186, 255])
      const width = wire ? (risk ? 1.8 : 1.2) : part === 'brace' ? 0.85 : part === 'insulator' ? 1.15 : 1.65
      return { a, b, index, width, tint }
    })
  }
  return {
    id,
    pg,
    path,
    sites,
    center,
    places,
    nearestSupport,
    supports,
    states,
    spanAlerts,
    lineModel,
    centreline,
    events: eventsFor(sites),
    lengthKm: pg ? path[path.length - 1].metres / 1000 : mcLength,
    centreSupport: pg ? 1 : nearestSupport([-120.235, 53.325]),
    name: pg ? 'Prince George' : 'Robson Valley',
  }
}

export const mcbrideLine = corridor(
  'mcbride',
  simulatedSupports(),
  conditions,
  [-120.23, 53.34],
  [
    ['McBride', [-120.17, 53.295]],
    ['Fraser River', [-120.244, 53.36]],
  ],
)
export const princeGeorgeLine = corridor(
  'prince-george',
  mappedSupports(),
  pgConditions,
  [-122.862, 53.8015],
  [
    ['West bend', [-122.901, 53.791]],
    ['LiDAR study · 2024', [-122.836, 53.789]],
  ],
)
export const LineContext = createContext(princeGeorgeLine)
export const useLine = () => useContext(LineContext)
export { study }

// A vertical marker on the same translated display wire as the geometry.
// The numeric gap comes exclusively from the original scan, in its own datum.
export function gapMarkers(index: number, ground: (number | null)[]) {
  const { path } = princeGeorgeLine
  const span = study.spans[index],
    a = path[index],
    b = path[index + 1]
  const z = ground[index],
    end = ground[index + 1]
  if (!span || z == null || end == null) return []
  const gaps = span.gaps.filter((g) => g !== null)
  const lowest = Math.min(...gaps.map((g) => g.gap))
  return gaps.map(({ t, band, gap }): Beam => {
    const start = a.attachments[band],
      finish = b.attachments[band]
    const offset = (p: typeof a, d: number): Point => [
      p.point[0] + (Math.cos(p.axis) * d) / (111195 * Math.cos((p.point[1] * Math.PI) / 180)),
      p.point[1] - (Math.sin(p.axis) * d) / 111195,
    ]
    const p = offset(a, start[0]),
      q = offset(b, finish[0])
    const x = p[0] + (q[0] - p[0]) * t,
      y = p[1] + (q[1] - p[1]) * t
    const wire = wireElevation(z + start[1], end + finish[1], span.bands[band].sag, t)
    return {
      a: [x, y, wire],
      b: [x, y, wire - gap],
      width: gap === lowest ? 4 : 1.5,
      tint: gap === lowest ? [255, 196, 85, 255] : [109, 244, 204, 175],
      index,
    }
  })
}
