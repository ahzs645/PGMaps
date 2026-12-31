// Derived, fixed study samples. See docs/corridor-data.md for the survey,
// licensing, filters and holdout checks. These are independent of the demo.
import { sample, history } from './surveys'
import type { Beam, Tint, Vertex } from './transmission'
import type { Point } from './scenario'
import { diagramForPoint } from './shell/handoff'

export const { poles, spans, tile } = sample
export const { passes, area, id: fireId } = history
export const perimeter: GeoJSON.FeatureCollection<GeoJSON.MultiPolygon> = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { id: fireId },
      geometry: { type: 'MultiPolygon', coordinates: history.geometry.coordinates },
    },
  ],
}
export const passBuckets = passes.map(({ time }) => {
  const start = new Date(time.replace(' ', 'T') + ':00Z')
  const tickLabel = time.slice(11)
  return {
    start,
    end: start,
    key: time,
    label: `May ${start.getUTCDate()}, ${tickLabel}`,
    tickLabel,
    periodStart: true,
  }
})
export const passCounts = new Map(passes.map((p) => [p.time, p.points.length]))

export function detections(step: number): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: passes.slice(0, step + 1).flatMap((p, i) =>
      p.points.map((coordinates, j) => ({
        type: 'Feature' as const,
        properties: { id: `${i}-${j}`, pass: i, current: i === step },
        geometry: { type: 'Point' as const, coordinates },
      })),
    ),
  }
}

type Wire = (typeof spans)[number]['wires'][number]
export function wireZ(w: Wire, t: number) {
  return w.z0 * (1 - t) + w.z1 * t - 4 * w.sag * t * (1 - t)
}
export function spanCenter(i: number): Point {
  const [x, y] = poles[i].point
  const [x1, y1] = poles[i + 1].point
  return [(x + x1) / 2, (y + y1) / 2]
}
export const station = (i: number) => `P0${i + 1} – P0${i + 2}`

/** Use the survey day or the archive's calendar date. The site clock is independent.
 * The mean of a pass's detections is a map centre, never a perimeter or a fire position. */
export function observationDiagram(mode: 'lidar' | 'fire', index: number) {
  if (mode === 'lidar')
    return diagramForPoint(spanCenter(index), 'LidarBC · ' + station(index), 150, true) + '&day=2021-07-29'
  const { points, time } = passes[index]
  const [lng, lat] = points.reduce<Point>(([x, y], [dx, dy]) => [x + dx, y + dy], [0, 0])
  const centre = [lng / points.length, lat / points.length]
  const label = fireId + ' · Pass ' + (index + 1) + ' centre'
  return diagramForPoint(centre, label, 1200, true) + '&day=' + time.slice(0, 10)
}
export function spanBearing(i: number) {
  const [x, y] = poles[i].point
  const [x1, y1] = poles[i + 1].point
  return (Math.atan2((x1 - x) * Math.cos((y * Math.PI) / 180), y1 - y) * 180) / Math.PI
}

// Wire elevations in the profile are in CGVD2013. On the map translate
// endpoints to the rendered terrain, preserving sag relative to their chord.
export function fittedLine(ground: number[], selected: number) {
  const beams: Beam[] = []
  const post: Tint = [244, 236, 198, 255],
    bright: Tint = [108, 248, 224, 255],
    pale: Tint = [223, 236, 237, 210]
  const vertex = (index: number, offset: number, z: number): Vertex => {
    const [x, y] = poles[index].point
    const angle = (spanBearing(Math.min(index, spans.length - 1)) * Math.PI) / 180
    return [
      x - (Math.cos(angle) * offset) / (111195 * Math.cos((y * Math.PI) / 180)),
      y + (Math.sin(angle) * offset) / 111195,
      z,
    ]
  }
  poles.forEach((p, i) => {
    const index = Math.min(i, spans.length - 1)
    const w = spans[index].wires[1]
    const top = ground[i] + (i === index ? w.z0 : w.z1) - p.ground
    beams.push(
      { index, a: vertex(i, 0, ground[i]), b: vertex(i, 0, top), width: 4, tint: post },
      { index, a: vertex(i, -1.14, top - 0.36), b: vertex(i, 1.14, top - 0.36), width: 2.5, tint: post },
    )
  })
  spans.forEach((span, index) => {
    for (const w of span.wires) {
      const from = vertex(index, w.y0, ground[index] - poles[index].ground)
      const to = vertex(index + 1, w.y1, ground[index + 1] - poles[index + 1].ground)
      const at = (t: number): Vertex => [
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t,
        from[2] + (to[2] - from[2]) * t + wireZ(w, t),
      ]
      for (let j = 0; j < 28; j++)
        beams.push({
          index,
          a: at(j / 28),
          b: at((j + 1) / 28),
          width: index === selected ? 2 : 1.35,
          tint: index === selected ? bright : pale,
        })
    }
  })
  return beams
}
