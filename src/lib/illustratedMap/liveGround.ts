/**
 * The ground under the live map's hatch (`LiveHatchMap`'s `ground`): what the relief is masked by.
 * Hill shading is drawn over the whole view, sea floor included, so everything outside a set of
 * land polygons is painted again over it: `outsideOf` is the complement of the land, as polygons
 * MapLibre can fill. DOM-free.
 */

type Ring = GeoJSON.Position[]

/** What lies under the live map's hatch, each off when absent; the drawing itself has none. */
export interface LiveGround {
  /** Faint hill shading on the province. */
  relief?: boolean
  /** Fine specks on the province, an SDF pattern. */
  grain?: boolean
}

/** Twice the signed area of a ring in its own coordinates (positive anticlockwise, y up). */
function signedArea(ring: Ring): number {
  let sum = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1])
  return sum
}
const wound = (ring: Ring, anticlockwise: boolean) =>
  signedArea(ring) > 0 === anticlockwise ? ring : [...ring].reverse()

function bounds(ring: Ring): [number, number, number, number] {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (const [x, y] of ring) {
    if (x < x0) x0 = x
    if (y < y0) y0 = y
    if (x > x1) x1 = x
    if (y > y1) y1 = y
  }
  return [x0, y0, x1, y1]
}

function inRing(ring: Ring, x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** The whole Web Mercator world, the complement's outer edge. */
const WORLD: Ring = [
  [-180, -85],
  [180, -85],
  [180, 85],
  [-180, 85],
  [-180, -85],
]

/**
 * Everything outside the land: the world with each outermost land polygon cut out, and each hole
 * of the land (a lake) with the land polygons inside it (its islands) cut out. Holes wind against
 * their outer ring, as MapLibre reads them; a ring the same way round would start a new polygon and
 * fill the land it should leave.
 */
export function outsideOf(land: GeoJSON.FeatureCollection): GeoJSON.FeatureCollection {
  const polygons = land.features.flatMap((feature) =>
    feature.geometry.type === 'Polygon'
      ? [feature.geometry.coordinates]
      : feature.geometry.type === 'MultiPolygon'
        ? feature.geometry.coordinates
        : [],
  )
  const holes = polygons.flatMap((polygon) =>
    polygon.slice(1).map((ring) => {
      const box = bounds(ring)
      return { ring, box, area: (box[2] - box[0]) * (box[3] - box[1]), islands: [] as Ring[] }
    }),
  )
  // A coarse grid of the holes' boxes, so each polygon tests only the holes round its first vertex.
  const CELL = 0.5
  const grid = new Map<string, number[]>()
  holes.forEach((hole, index) => {
    for (let gx = Math.floor(hole.box[0] / CELL); gx <= Math.floor(hole.box[2] / CELL); gx++)
      for (let gy = Math.floor(hole.box[1] / CELL); gy <= Math.floor(hole.box[3] / CELL); gy++) {
        const key = `${gx},${gy}`
        const list = grid.get(key)
        if (list) list.push(index)
        else grid.set(key, [index])
      }
  })
  const outermost: Ring[] = []
  for (const polygon of polygons) {
    const outer = polygon[0]
    if (!outer?.length) continue
    // An island lies in the smallest lake whose box holds its box and whose ring holds most of a
    // few of its vertices: a coast's first vertex can sit on a lake's edge where the two meet.
    const [b0, b1, b2, b3] = bounds(outer)
    const [x, y] = outer[0]
    const step = Math.max(1, Math.floor(outer.length / 7))
    let home: (typeof holes)[number] | null = null
    for (const index of grid.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? []) {
      const hole = holes[index]
      const [x0, y0, x1, y1] = hole.box
      if (b0 < x0 || b2 > x1 || b1 < y0 || b3 > y1 || (home && hole.area >= home.area)) continue
      let votes = 0
      let cast = 0
      for (let k = 0; k < outer.length && cast < 7; k += step, cast++)
        if (inRing(hole.ring, outer[k][0], outer[k][1])) votes++
      if (votes * 2 > cast) home = hole
    }
    if (home) home.islands.push(outer)
    else outermost.push(outer)
  }
  const polygon = (outer: Ring, cut: Ring[]): GeoJSON.Feature => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: [wound(outer, true), ...cut.map((ring) => wound(ring, false))] },
  })
  return {
    type: 'FeatureCollection',
    features: [polygon(WORLD, outermost), ...holes.map((hole) => polygon(hole.ring, hole.islands))],
  }
}
