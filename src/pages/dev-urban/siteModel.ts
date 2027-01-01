import tesselate from '@turf/tesselate'
import { boundsCenter, polygonParts } from '@pgmaps/geo-toolkit/calculations'
import { toWavefrontObj, type ObjObject, type ObjVertex } from '@pgmaps/geo-toolkit/export'
import { localPoint } from '@pgmaps/geo-toolkit/planning'
import { buildingFeatures, streetFeatures } from './project'
import type { StreetProfile } from './street/profile'
import type { Study, UrbanScenario } from './types'

type Point = GeoJSON.Position
const vertex = ([x, y]: Point, z: number): ObjVertex => [x, y, z]
const cross = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

type Triangle = [Point, Point, Point]
const edgeKey = (a: Point, b: Point) => `${a}|${b}`

/** Interior edges cancel in opposite pairs. A complete cap leaves exactly the footprint edges. */
function capBoundary(triangles: Triangle[]) {
  const edges = new Map<string, [Point, Point]>()
  for (const triangle of triangles) {
    for (let i = 0; i < 3; i++) {
      const a = triangle[i]
      const b = triangle[(i + 1) % 3]
      if (!edges.delete(edgeKey(b, a))) edges.set(edgeKey(a, b), [a, b])
    }
  }
  return edges
}

/** Split only at intervening source corners. Never move a vertex or fill a courtyard. */
function intervening(a: Point, b: Point, vertices: Point[]) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const axis = Math.abs(dx) >= Math.abs(dy) ? 0 : 1
  const min = Math.min(a[axis], b[axis])
  const max = Math.max(a[axis], b[axis])
  const direction = Math.sign(b[axis] - a[axis])
  return vertices
    .filter((p) => {
      if (p[axis] <= min || p[axis] >= max) return false
      // Allow only roundoff in a cancelling determinant, independent of the model's units.
      const u = dx * (p[1] - a[1])
      const v = dy * (p[0] - a[0])
      return Math.abs(u - v) <= 8 * Number.EPSILON * (Math.abs(u) + Math.abs(v))
    })
    .sort((p, q) => direction * (p[axis] - q[axis]))
}

/**
 * Earcut can bridge aligned holes with a single edge facing several shorter
 * ones. Split that triangle into a fan from its opposite corner so the roof,
 * floor and walls all share the same edges. Other sides may need a split too.
 */
function splitTriangle(triangle: Triangle, splits: Map<string, Point[]>): Triangle[] {
  for (let i = 0; i < 3; i++) {
    const a = triangle[i]
    const b = triangle[(i + 1) % 3]
    const c = triangle[(i + 2) % 3]
    const middle = splits.get(edgeKey(a, b))
    if (!middle) continue
    const chain = [a, ...middle, b]
    const pieces: Triangle[] = []
    for (let j = 1; j < chain.length; j++) {
      pieces.push(...splitTriangle([chain[j - 1], chain[j], c], splits))
    }
    return pieces
  }
  return [triangle]
}

/** Triangulate each projected part and its holes together. A street needs only its upper surface. */
function* faces(coordinates: Point[][], height: number): Generator<ObjVertex[]> {
  const geometry: GeoJSON.Polygon = { type: 'Polygon', coordinates }
  const mesh = tesselate({ type: 'Feature', properties: {}, geometry })
  let triangles: Triangle[] = []
  for (const feature of mesh.features) {
    const [a, b, c] = feature.geometry.coordinates[0]
    const turn = cross(a, b, c)
    if (turn) triangles.push(turn > 0 ? [a, b, c] : [a, c, b])
  }

  const outline = new Set<string>()
  let expected = 0
  for (const [index, ring] of coordinates.entries()) {
    let area = 0
    for (let i = 2; i < ring.length; i++) area += cross(ring[0], ring[i - 1], ring[i])
    expected += (index ? -1 : 1) * Math.abs(area)
    // Put solid to the left, independent of source winding.
    const forward = index === 0 ? area > 0 : area < 0
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1]
      const b = ring[i]
      outline.add(forward ? edgeKey(a, b) : edgeKey(b, a))
    }
  }
  let boundary = capBoundary(triangles)
  const splits = new Map<string, Point[]>()
  const vertices = coordinates.flatMap((ring) => ring.slice(0, -1))
  for (const [key, [a, b]] of boundary) {
    if (outline.has(key)) continue
    const middle = intervening(a, b, vertices)
    if (middle.length) splits.set(key, middle)
  }
  if (splits.size) {
    triangles = triangles.flatMap((triangle) => splitTriangle(triangle, splits))
    boundary = capBoundary(triangles)
  }
  let twiceArea = 0
  for (const [a, b, c] of triangles) {
    const area = cross(a, b, c)
    if (!(area > 0)) throw Error('Could not triangulate the footprint at this precision.')
    twiceArea += area
  }
  if (
    !twiceArea ||
    Math.abs(twiceArea - expected) > Math.max(1e-7, expected * 1e-8) ||
    boundary.size !== outline.size ||
    [...boundary.keys()].some((edge) => !outline.has(edge))
  )
    throw Error('Could not triangulate the complete footprint. Check the polygon edges and holes.')

  for (const [a, b, c] of triangles) {
    yield [vertex(a, height), vertex(b, height), vertex(c, height)]
    if (height) yield [vertex(a, 0), vertex(c, 0), vertex(b, 0)]
  }
  if (!height) return
  for (const [a, b] of boundary.values()) {
    yield [vertex(a, 0), vertex(b, 0), vertex(b, height)]
    yield [vertex(a, 0), vertex(b, height), vertex(a, height)]
  }
}

/** Flat massing shares the terrain preview's southwest origin and mid-latitude horizontal scale. */
export function siteModel(study: Study, scenario: UrbanScenario, street: StreetProfile, baseline: boolean): string {
  const centre = boundsCenter(study.site)!
  const [west, south] = study.bounds
  const [x0, y0] = localPoint(centre, [west, south])
  const project = (ring: Point[]) =>
    ring.map(([lng, lat]) => {
      const [x, y] = localPoint(centre, [lng, lat])
      return [x - x0, y - y0]
    })
  const outline = (ring: Point[]) => project(ring).map((p) => vertex(p, 0))
  const objects: ObjObject[] = [{ name: 'Site_boundary', lines: study.site.coordinates.map(outline) }]
  const comments = [
    `PG Maps Urban studio · ${baseline ? 'Existing' : 'Proposed'} site model`,
    'Local metres. X east, Y north, Z up. Flat ground at Z = 0. Terrain and ground elevations omitted.',
    `WGS84 origin (longitude, latitude): ${west}, ${south}`,
    `Horizontal scale at latitude ${centre[1]} degrees. Neighbourhood approximation.`,
    'Whole intersecting footprints with flat roofs. Overlapping buildings remain separate.',
    'Unknown heights appear as outlines only. Building dimensions are for planning use.',
  ]
  const buildings = buildingFeatures(study, scenario, baseline)
  if (buildings.some(({ properties }) => properties.source.startsWith('PG Maps LiDAR')))
    comments.push('Province of British Columbia · LiDAR. Roof candidates are unverified and may be building parts.')
  if (buildings.some(({ properties }) => properties.source.startsWith('City of Prince George')))
    comments.push('City of Prince George · Open Data. Civic facilities only.')
  buildings.forEach(({ geometry, properties: b }, index) => {
    // buildingFeatures uses the same buildingHeightM calculation as the map and inventory exports.
    const height = b.displayHeightM
    const description =
      height === null
        ? 'Height unknown. Outline only.'
        : b.heightM !== null
          ? `Explicit height ${height} m.`
          : `Estimated height ${Number(height.toPrecision(12))} m from ${b.floors} floors at ${study.floorHeightM} m per floor.`
    const parts = polygonParts(geometry)
    parts.forEach((rings, i) => {
      objects.push({
        name: `Building_${index + 1}_${b.name}${parts.length > 1 ? '_part_' + (i + 1) : ''}`,
        comments: [`${b.name} · ID ${b.id} · ${b.source}`, description],
        ...(height === null ? { lines: rings.map(outline) } : { faces: faces(rings.map(project), height) }),
      })
    })
  })
  if (!baseline && scenario.corridor) {
    streetFeatures(scenario, street).features.forEach(({ geometry, properties }, i) => {
      objects.push({
        name: `Street_${i + 1}_${properties?.label}`,
        comments: [`${street.name} · ${properties?.label} · ${properties?.widthM} m wide. Flat band at ground level.`],
        faces: faces(geometry.coordinates.map(project), 0),
      })
    })
  }
  return toWavefrontObj(objects, { comments })
}
