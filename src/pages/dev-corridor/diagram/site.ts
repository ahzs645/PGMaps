import { intersection, type Polygon } from 'polygon-clipping'
import { metresBetween, pointOnBearing } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { elevationAt, fromGeo, networkOf, toGeo, type Relief } from '../city/cityModel'
import type { CityData, Outline, XY } from '../city/sceneData'
import { ORIGIN, citySite, type Site, type Style, type BuildingChange } from './model'
import { clipPath, siteExtent } from './clip'

export type Building = {
  id: string
  name: string
  rings: Outline
  at: XY
  height: number | null
  use: NonNullable<BuildingChange['use']>
}
export type Street = { name: string; kind: 'primary' | 'secondary' | 'local' | 'rail' | 'trail'; path: XY[] }
export type Tree = { id: string; at: XY; height: number | null; species: string }
export interface Context {
  buildings: Building[]
  roads: Street[]
  parks: Outline[]
  water: Outline[]
  trees: Tree[]
  mains: { path: XY[]; kind: ReturnType<typeof networkOf> }[]
  lights: XY[]
  zones: Outline[]
  flood: Outline[]
  elevation?: (at: XY) => number
  source: string
  note?: string
}
export const emptyContext = (source: string): Context => ({
  buildings: [],
  roads: [],
  parks: [],
  water: [],
  trees: [],
  mains: [],
  lights: [],
  zones: [],
  flood: [],
  source,
})
export const cityCentre = (site: Site) => fromGeo([site.lng, site.lat], ORIGIN)
export { siteFor, inCity } from './model'
/** Use the city's surveyed frame there and the toolkit's local plane everywhere else. */
export function localPoint(site: Site, lng: number, lat: number): XY {
  const origin: XY = [site.lng, site.lat]
  if (site.source === 'city') return fromGeo([lng, lat], origin)
  // Scale eastings at the origin latitude, matching pointOnBearing in the inverse transform.
  return [
    Math.sign(lng - site.lng) * metresBetween(origin, [lng, site.lat]),
    Math.sign(site.lat - lat) * metresBetween(origin, [site.lng, lat]),
  ]
}
export function geographic(site: Site, [x, z]: XY): XY {
  if (site.source === 'city') return toGeo([x, z], [site.lng, site.lat])
  return pointOnBearing([site.lng, site.lat], (Math.atan2(x, -z) * 180) / Math.PI, Math.hypot(x, z))
}
export function siteBounds(site: Site, r: number): [number, number, number, number] {
  const [w, s] = geographic(site, [-r, r]),
    [e, n] = geographic(site, [r, -r])
  if (n > 85 || s < -85 || w < -180 || e > 180 || w >= e || s >= n)
    throw Error('The study crosses the map limit. Use a blank site for a solar study here.')
  return [w, s, e, n]
}
export function searchCity(data: CityData, query: string): Site[] {
  const q = query.toLowerCase().trim()
  if (q.length < 2) return []
  const results: Site[] = []
  for (const set of [data.buildings, data.parks, data.places, data.addresses]) {
    for (const { at, name } of set) {
      if (name?.toLowerCase().includes(q) && !results.some((p) => p.name === name))
        results.push(citySite(at, name.slice(0, 100)))
      if (results.length === 8) return results
    }
  }
  return results
}
export function usage(kind: string): Building['use'] {
  if (/education|school|university|college|kindergarten/i.test(kind)) return 'education'
  if (/medical|clinic|hospital|health|emergency|pharmacy/i.test(kind)) return 'health'
  if (/government|cultural|religious|community|recreation|civic|public|library|museum|townhall/i.test(kind))
    return 'civic'
  if (/industrial|airport|transportation|utility|power|warehouse|station/i.test(kind)) return 'utility'
  return 'regular'
}
/** The street inventory has no functional class. This is a drawing convention, never a route rating. */
export function roadKind(road: CityData['roads'][number]): Street['kind'] {
  if (road.kind !== 'street') return road.kind
  if (/^(hwy |highway |victoria st|15th ave|1st ave|central st|queensway|cariboo )/i.test(road.name)) return 'primary'
  return /blvd|boulevard|avenue| ave\b|pkwy| dr\b| rd\b/i.test(road.name) ? 'secondary' : 'local'
}
export function meets(line: XY[], r: number) {
  return ![0, 1].some((axis) => line.every((p) => p[axis] < -r) || line.every((p) => p[axis] > r))
}
export function boundary(radius: number, shape: Style['footprint'], n = 160): XY[] {
  const pts: XY[] =
    shape === 'square'
      ? [
          [-radius, -radius],
          [radius, -radius],
          [radius, radius],
          [-radius, radius],
        ]
      : Array.from({ length: n }, (_, i) => [
          Math.sin((i * 2 * Math.PI) / n) * radius,
          -Math.cos((i * 2 * Math.PI) / n) * radius,
        ])
  return [...pts, pts[0]]
}
export function inside([x, z]: XY, radius: number, shape: Style['footprint']) {
  return (shape === 'circle' ? Math.hypot(x, z) : Math.max(Math.abs(x), Math.abs(z))) <= radius
}
export function cropBuildings(buildings: Building[], r: number, shape: Style['footprint']): Building[] {
  const clip: Polygon = [boundary(r, shape)]
  return buildings.flatMap((b) => {
    if (!meets(b.rings[0], r)) return []
    if (b.rings[0].every((p) => inside(p, r, shape))) return [b]
    return intersection(b.rings, clip).map((rings) => ({ ...b, rings }))
  })
}

export function cityContext(data: CityData, grid: Relief, site: Site, r: number): Context {
  const [x, z] = fromGeo([site.lng, site.lat], data.origin)
  const local = ([a, b]: XY): XY => [a - x, b - z]
  const path = (pts: XY[]) => pts.map(local)
  const outline = (rings: Outline) => rings.map(path)
  const near = ([a, b]: XY, extra = 0) => Math.abs(a - x) < r + extra && Math.abs(b - z) < r + extra
  const relevant = (line: XY[]) =>
    !line.every((p) => p[0] < x - r - 8) &&
    !line.every((p) => p[0] > x + r + 8) &&
    !line.every((p) => p[1] < z - r - 8) &&
    !line.every((p) => p[1] > z + r + 8)
  const localAreas = (areas: { rings: Outline }[]) =>
    areas.filter((a) => relevant(a.rings[0])).map((a) => outline(a.rings))
  const beyond = Math.abs(x) + r > data.bounds[2] || Math.abs(z) + r > data.bounds[3]
  return {
    source: 'City of Prince George · ' + data.asOf,
    note: beyond ? 'This site crosses the city sheet. Areas outside it have no city data or relief.' : undefined,
    buildings: data.buildings
      .filter((b) => relevant(b.rings[0]))
      .map((b) => ({
        id: 'b-' + b.id,
        name: b.name || b.kind + ' ' + b.id,
        at: local(b.at),
        height: b.height,
        rings: outline(b.rings),
        use: usage(b.kind),
      })),
    trees: data.trees.flatMap((t, i) => (near(t.at) ? [{ ...t, id: 'tree-' + i, at: local(t.at) }] : [])),
    roads: data.roads
      .filter((s) => relevant(s.path))
      .map((s) => ({ name: s.name, kind: roadKind(s), path: path(s.path) })),
    water: data.rivers.filter((a) => relevant(a[0])).map(outline),
    parks: localAreas(data.parks),
    mains: data.mains.filter((m) => relevant(m.path)).map((m) => ({ kind: networkOf(m), path: path(m.path) })),
    zones: localAreas(data.zones),
    flood: localAreas(data.flood),
    lights: data.lights.filter((p) => near(p)).map(local),
    elevation: ([a, b]) =>
      Math.abs(a + x) <= 4000 && Math.abs(b + z) <= 4000 ? elevationAt(grid, [a + x, b + z]) : NaN,
  }
}
export function floorAt(source: Context, style: Style) {
  const centre = source.elevation?.([0, 0])
  const origin = centre !== undefined && Number.isFinite(centre) ? centre : 0
  const sample = (at: XY) => {
    const level = source.elevation?.(at)
    return (
      (style.terrain && level !== undefined && Number.isFinite(level) ? (level - origin) * style.relief : 0) +
      style.elevation
    )
  }
  return { origin, sample }
}
export function study(data: Context, p: { radius: number; style: Pick<Style, 'footprint'> }) {
  const {
    radius,
    style: { footprint },
  } = p
  const extent = siteExtent(radius, footprint)
  return {
    ...data,
    buildings: cropBuildings(data.buildings, radius, footprint),
    trees: data.trees.filter((t) => inside(t.at, radius, footprint)),
    roads: data.roads.flatMap((street) => clipPath(street.path, extent).map((path) => ({ ...street, path }))),
  }
}
