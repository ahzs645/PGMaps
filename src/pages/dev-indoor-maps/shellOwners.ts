/**
 * Which building each triangle of the campus's outside walls and roofs belongs to, so that one can be left out. The
 * drawing itself has the joined buildings as one. No DOM.
 */
import { siteToMap, type CampusSite } from './campusSite'
import type { Frame } from './mapFloors'

type Local = Pick<Frame, 'locate' | 'metre'>
type Ring = readonly (readonly [number, number])[]

/** How far a point is outside a building, in the ring's units: less than 0 inside. */
function outside(parts: readonly (readonly Ring[])[], x: number, y: number) {
  let inside = false
  let nearest = Infinity
  for (const part of parts)
    for (const ring of part)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, ay] = ring[j]
        const [bx, by] = ring[i]
        if (by > y !== ay > y && x < ((ax - bx) * (y - by)) / (ay - by) + bx) inside = !inside
        const [dx, dy] = [bx - ax, by - ay]
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
        nearest = Math.min(nearest, Math.hypot(ax + t * dx - x, ay + t * dy - y))
      }
  return inside ? -nearest : nearest
}

/** Metres within which two joined buildings share a wall. It stays with the one that opened first. */
const SHARED = 0.6

/**
 * The building of each triangle of `vertices`, six numbers a corner as `shellVertices` writes them. `order` has the
 * buildings from the first that opened to the last. What stands in one of the `areas` belongs to its building, whatever
 * the outlines say.
 */
export function shellOwners(
  vertices: Float32Array,
  frame: Local,
  site: CampusSite,
  order: readonly string[],
  areas: Readonly<Record<string, readonly [number, number][]>> = {},
) {
  const metres = (at: [number, number]): [number, number] => {
    const [x, y] = frame.locate(at, 0)
    return [x / frame.metre, y / frame.metre]
  }
  const own = Object.entries(areas).map(([id, ring]) => ({ id, parts: [[ring.map(metres)]] }))
  const buildings = order.flatMap((id) => {
    const found = site.buildings.find((building) => building.id === id)
    if (!found) return []
    const parts = found.parts.map((part) =>
      part.map((ring) => ring.map((at) => metres(siteToMap(site, at) as [number, number]))),
    )
    return [{ id, parts }]
  })
  const known = new Map<string, string>()
  return Array.from({ length: vertices.length / 18 }, (_, i) => {
    const mid = (axis: number) =>
      (vertices[18 * i + axis] + vertices[18 * i + 6 + axis] + vertices[18 * i + 12 + axis]) / 3 / frame.metre
    const [x, y] = [mid(0), mid(1)]
    // Many triangles stand over one another.
    const key = `${x.toFixed(1)} ${y.toFixed(1)}`
    let owner = known.get(key)
    if (owner === undefined) {
      owner = own.find(({ parts }) => outside(parts, x, y) < 0)?.id
      let best = Infinity
      if (!owner)
        for (const { id, parts } of buildings) {
          const away = outside(parts, x, y)
          if (away < best - (best < SHARED ? SHARED : 0)) [best, owner] = [away, id]
        }
      known.set(key, (owner ??= ''))
    }
    return owner
  })
}

/** The same drawing with some buildings' triangles folded to nothing, so that every index into it still holds. */
export function withoutBuildings(vertices: Float32Array, owners: readonly string[], left: ReadonlySet<string>) {
  if (!owners.some((owner) => left.has(owner))) return vertices
  const out = vertices.slice()
  owners.forEach((owner, i) => {
    if (!left.has(owner)) return
    out.copyWithin(18 * i + 6, 18 * i, 18 * i + 3)
    out.copyWithin(18 * i + 12, 18 * i, 18 * i + 3)
  })
  return out
}
