/**
 * Whether a point lies inside an outline, by counting the edges a ray from it crosses (even-odd). The one copy for
 * the site: pages used to carry their own.
 *
 * Coordinates are used as given, so they may be degrees, projected metres or pixels. A ring may repeat its first
 * point at the end or not. A point exactly on an edge can answer either way: code that has to count the edge as
 * inside, or within a tolerance (the road designer's route searches), keeps its own test. No DOM or network access.
 */
type Points = ArrayLike<ArrayLike<number>>

export function pointInRing(x: number, y: number, ring: Points): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j]
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

/** Inside a polygon given as rings: a hole's ring takes its ground back out. */
export function pointInRings(x: number, y: number, rings: readonly Points[]): boolean {
  let inside = false
  for (const ring of rings) if (pointInRing(x, y, ring)) inside = !inside
  return inside
}

/** Inside a multipolygon (`[polygon][ring][point]`), whose polygons do not overlap. */
export function pointInPolygons(x: number, y: number, polygons: readonly (readonly Points[])[]): boolean {
  let inside = false
  for (const rings of polygons) if (pointInRings(x, y, rings)) inside = !inside
  return inside
}
