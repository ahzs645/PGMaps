/** A map of the campus plan as the editor's map shows it: its rows, what each draws, and what is under a tap. No DOM. */
import type { Point } from '@/lib/mapSheet/drawOps'
import { flatten } from './areaDraw'
import { isInside } from './areaShape'
import { siteToMap, type CampusSite } from './campusSite'
import { futureBuildings, planTitle } from './planDraft'
import { pointsOf, type CampusPlan, type PlanFeature } from './planLayers'
import { buildingRows, type PlanLook, type PlanMap, type PlanMapLayer } from './planMaps'
import { middleOf, sidesToSnap, snapPlace } from './planOutline'
import { CAMPUS_FRAME, featuresOn, proposedLook } from './planPage'
import type { XY } from './walking'

export interface PlanRow {
  /** Unique among all maps, so that what is hidden stays hidden. */
  id: string
  layer: PlanMapLayer
  features: PlanFeature[]
}
/** The rows of a map's legend in the order they are drawn, each with what it shows. */
export function planRows(map: PlanMap, plan: CampusPlan): PlanRow[] {
  const own = map.layers.some(({ kinds }) => kinds.includes('building'))
  const layers: PlanMapLayer[] = [
    ...map.layers,
    ...(map.base === 'future' && !own ? [{ ...futureBuildings, look: proposedLook }] : []),
  ]
  return layers.map((layer, i) => ({
    id: map.id + '/' + i,
    layer,
    features: featuresOn(map, layer, plan.features),
  }))
}

export type RowShape = 'point' | 'circle' | 'line' | 'area'
export function rowShape({ layer, features: [first] }: PlanRow): RowShape {
  if (!first) return layer.look.width ? 'line' : layer.look.size || layer.numbered ? 'point' : 'area'
  return 'line' in first.shape ? 'line' : 'area' in first.shape ? 'area' : first.radius ? 'circle' : 'point'
}

/** A closed ring round a place, so many metres from it. */
function circle(at: XY, metres: number, steps = 40): XY[] {
  const { from } = flatten(at)
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = (2 * Math.PI * (i % steps)) / steps
    return from([metres * Math.cos(a), metres * Math.sin(a)])
  })
}
/** What an area covers, or a point with a size. */
const ringsOf = ({ shape, radius }: PlanFeature): XY[][] =>
  'area' in shape ? shape.area : 'point' in shape && radius ? [circle(shape.point, radius)] : []

export type Drawn = GeoJSON.FeatureCollection<GeoJSON.Geometry, { id: string; status: string }>
/** A row's areas, lines and points. A circle on the ground is an area. */
export function drawnRow({ features }: Pick<PlanRow, 'features'>): { areas: Drawn; lines: Drawn; points: Drawn } {
  const all: Record<'areas' | 'lines' | 'points', Drawn['features']> = { areas: [], lines: [], points: [] }
  for (const feature of features) {
    const { id, status, shape } = feature
    const rings = ringsOf(feature)
    const [to, geometry]: [keyof typeof all, GeoJSON.Geometry] = rings.length
      ? ['areas', { type: 'Polygon', coordinates: rings }]
      : 'line' in shape
        ? ['lines', { type: 'LineString', coordinates: shape.line }]
        : ['points', { type: 'Point', coordinates: pointsOf(feature)[0] }]
    all[to].push({ type: 'Feature', properties: { id, status }, geometry })
  }
  const collection = (list: Drawn['features']): Drawn => ({ type: 'FeatureCollection', features: list })
  return { areas: collection(all.areas), lines: collection(all.lines), points: collection(all.points) }
}

/** A look's page sizes as pixels on the screen. Its dashes are in widths of the line, as the map takes them. */
export function screenLook({ width = 1, dash, beside }: PlanLook) {
  const pixels = Math.min(10, 1.6 + width * 1.3)
  return {
    width: pixels,
    dash: dash?.map((part) => Math.round((part / width) * 100) / 100),
    round: !dash || dash[0] === 0,
    offset: beside ? beside * pixels : 0,
  }
}

export interface Arrowhead {
  key: string
  at: XY
  /** Degrees clockwise from north. */
  bearing: number
  look: PlanLook
  proposed: boolean
}
const bearingOf = (from: XY, to: XY) => {
  const [x, z] = flatten(from).to(to)
  return ((Math.atan2(x, -z) * 180) / Math.PI + 360) % 360
}
/** The arrows of a row: places that face a way, and the ends of lines. */
export const arrowsOf = ({ layer: { look }, features }: PlanRow): Arrowhead[] =>
  features.flatMap(({ id, shape, bearing, arrows, status }) => {
    const proposed = status === 'proposed'
    if ('point' in shape)
      return look.arrow && bearing !== undefined ? [{ key: id, at: shape.point, bearing, look, proposed }] : []
    if (!('line' in shape) || !arrows) return []
    const { line } = shape
    return (arrows === 'both' ? (['start', 'end'] as const) : [arrows]).map((end) => {
      const run = end === 'end' ? line : [...line].reverse()
      const tip = run.at(-1)!
      return { key: id + end, at: tip, bearing: bearingOf(run.at(-2)!, tip), look, proposed }
    })
  })

export interface PlanLabel {
  key: string
  at: XY
  text: string
  /** A number in a disc, or a name beside what it is of. */
  number?: true
  colour: string
}
export const labelsOf = ({ layer, features }: PlanRow): PlanLabel[] =>
  features.flatMap((feature, i): PlanLabel[] => {
    const { id, ref, name } = feature
    const own = { key: id, at: middleOf(feature), colour: layer.look.colour }
    if (layer.numbered) return ref ? [{ ...own, text: ref, number: true }] : []
    // A trail in several pieces has its name once.
    return layer.named && name && features.findIndex((f) => f.name === name) === i ? [{ ...own, text: name }] : []
  })

/** The campus buildings from above, in the colours of a map that tells them apart. */
export function buildingShapes(site: CampusSite, map: PlanMap, plan: CampusPlan, plain: string) {
  const { buildings: by } = map
  const colourOf = (id: string) => {
    const facts = by && plan.buildings[id]?.[by]
    return facts ? (buildingRows[by] as Record<string, { colour: string }>)[facts].colour : plain
  }
  return {
    type: 'FeatureCollection' as const,
    features: site.buildings.map(({ id, parts }) => ({
      type: 'Feature' as const,
      properties: { id, colour: colourOf(id) },
      geometry: {
        type: 'MultiPolygon' as const,
        coordinates: parts.map((rings) =>
          rings.map((ring) => {
            const places = ring.map((point: Point) => siteToMap(site, point))
            return [...places, places[0]]
          }),
        ),
      },
    })),
  }
}
export type BuildingShapes = ReturnType<typeof buildingShapes>
export const onCampus = ({ base }: Pick<PlanMap, 'base'>) => base === 'campus' || base === 'future'

/** What to bring into view for a map. */
export function planView(map: PlanMap, rows: readonly PlanRow[], site: CampusSite): XY[] {
  if (map.extent) {
    const [west, south, east, north] = map.extent
    return [
      [west, south],
      [east, north],
    ]
  }
  if (!onCampus(map)) return rows.flatMap(({ features }) => features.flatMap(pointsOf))
  const { west, south, east, north } = CAMPUS_FRAME
  return [siteToMap(site, [west, south]), siteToMap(site, [east, north])]
}

const insideRings = (at: XY, rings: readonly XY[][]) =>
  rings.reduce((inside, ring) => inside !== isInside(at, ring), false)
/**
 * What a tap may have meant, the topmost first. A point that is near comes before a line, and a line before the areas
 * under both.
 */
export function planHits(rows: readonly PlanRow[], at: XY, reach: number): PlanFeature[] {
  const { to } = flatten(at)
  const all = [...new Set([...rows].reverse().flatMap(({ features }) => features))]
  const away = (feature: PlanFeature) => Math.hypot(...to(middleOf(feature)))
  const points = all.filter((feature) => 'point' in feature.shape && !feature.radius && away(feature) < reach)
  if (points.length) return points.sort((a, b) => away(a) - away(b))
  const lines = all.flatMap((feature) => {
    const on = 'line' in feature.shape && snapPlace(sidesToSnap([feature.shape]), at, reach * 0.7)
    return on ? [{ feature, away: Math.hypot(...to(on)) }] : []
  })
  // Where paths meet, only one of those that would read alike in a list: the nearest.
  if (lines.length)
    return lines
      .sort((a, b) => a.away - b.away)
      .map(({ feature }) => feature)
      .filter((f, i, near) => near.findIndex((g) => planTitle(g) === planTitle(f) && g.status === f.status) === i)
  return all.filter((feature) => insideRings(at, ringsOf(feature)))
}
/** The building under a tap. */
export const buildingAt = ({ features }: BuildingShapes, at: XY) =>
  features.find(({ geometry }) => geometry.coordinates.some((rings) => insideRings(at, rings)))?.properties.id
