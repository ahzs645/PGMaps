import { foldShortDetours } from '../lib/transitAlignments'
import { diagramJunctions } from './diagramJunctions'
import { bundleRoutes, OVERVIEW_SNAP_METRES, type Point, type RouteInput } from '../lib/transitiveBundling'
import type { Exchange } from './network'

// The system map shows one transfer per exchange. The bay plans on page 14
// show the individual platforms. These extents in metres cover the turning
// loops of the scheduled shapes, which can be much larger than the bays.
const loopRadius: Record<string, number> = {
  Downtown: 85,
  Hart: 305,
  Nicholson: 74,
  'Pine Centre': 375,
  Spruceland: 330,
  UNBC: 100,
  Westgate: 320,
}

// The short blocks in the guide's Downtown inset fit at this scale.
// Show through routes at city scale, local circulation next, then bays.
export const LOCAL_ZOOM = 14

// Fold only the continuous portion of a trip that actually reaches the
// exchange. A short turn or a passing trip can use the same route number.
// Keep the southern approaches on Victoria and Patricia. At city scale
// group the short one-way loops north of 7th along a single cross street.
function foldDowntown(source: Point[], station: Point) {
  // Three intersections along the simplified 4th Avenue, in metres from A.
  const point = (east: number, north: number): Point => [station[0] + east / 65400, station[1] + north / 111320]
  const vancouver = point(-285, 510)
  const victoria = point(-110, 426)
  const dominion = point(172, 290)
  const inside = (p: Point) => {
    const x = (p[0] - station[0]) * 65400,
      y = (p[1] - station[1]) * 111320
    return x > -725 && x < 350 && y > -310 && y < 810
  }
  const path: Point[] = []
  for (let i = 0; i < source.length; ) {
    if (!inside(source[i])) {
      path.push(source[i++])
      continue
    }
    const start = i
    let arrives = false
    while (i < source.length && inside(source[i])) {
      const p = source[i++]
      if (Math.hypot((p[0] - station[0]) * 65400, (p[1] - station[1]) * 111320) < loopRadius.Downtown) arrives = true
    }
    if (!arrives) {
      path.push(...source.slice(start, i))
      continue
    }
    for (let j = start; j < i; j++) {
      const p = source[j]
      const east = (p[0] - station[0]) * 65400
      const north = (p[1] - station[1]) * 111320
      // Downtown avenues run southeast, dropping 0.48 m per metre east.
      // Project onto both grid axes so both directions use the same turns.
      const above = north + 0.48 * east
      const across = east - 0.48 * north
      if (above < 160) path.push(p)
      else if (across < -425) path.push(vancouver)
      else if (across < -201) path.push(victoria)
      else path.push(dominion)
    }
  }
  return path
}

export function stationDiagram(shapes: RouteInput[], exchanges: Exchange[], level: 'city' | 'local' = 'local') {
  const compact = level === 'city'
  const anchors = new Map<Point, string>()
  const stations = exchanges.map(({ name, longitude, latitude, routes }) => {
    const point: Point = [longitude, latitude]
    anchors.set(point, name)
    return { name, point, routes, radius: loopRadius[name] ?? 75 }
  })
  const routes = compact ? shapes.map(foldShortDetours) : shapes
  const diagram = diagramJunctions(routes, compact).map(({ id, coordinates: source }) => {
    const stops = stations.filter((s) => s.routes.includes(id))
    const coordinates: Point[] = []
    const downtown = compact && stops.find((s) => s.name === 'Downtown')
    for (const p of downtown ? foldDowntown(source, downtown.point) : source) {
      const station = stops.find(({ name, point, radius }) => {
        const x = (p[0] - point[0]) * 65400
        const y = (p[1] - point[1]) * 111320
        // Include the turns from both sides of 5th Ave in Spruceland.
        // The through streets just to the south stay separate from the loop.
        if (name === 'Spruceland') return x > -225 && x < 300 && y > -140 && y < radius
        return Math.hypot(x, y) < radius
      })
      const next = station?.point ?? p
      if (coordinates.at(-1) !== next) coordinates.push(next)
    }
    return { id, coordinates }
  })
  const corridors = bundleRoutes(diagram, OVERVIEW_SNAP_METRES, anchors)
  if (compact) return corridors
  // As in the Downtown inset, spread the short blocks around 4th Avenue
  // so six lanes at the exchange clear the turn on Quebec. Enlarge the
  // central 200 m by half and taper to the street grid by 450 m. Keep
  // the station fixed and reuse each junction across every approach.
  const positions = new Map<Point, Point>()
  for (const c of corridors) {
    c.diagram = c.diagram.map((p) => {
      if (positions.has(p)) return positions.get(p)!
      const dx = p[0] + 122.7459,
        dy = p[1] - 53.916
      const d = Math.hypot(dx * 65400, dy * 111320)
      const scale = Math.min(1, (450 - d) / 250) * 0.5
      if (scale <= 0 || anchors.has(p)) return p
      const moved: Point = [p[0] + dx * scale, p[1] + dy * scale]
      positions.set(p, moved)
      return moved
    })
  }
  return corridors
}
