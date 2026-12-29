/**
 * A short, stable key for a shape or any text: FNV-1a, and a shape's type, length and hash. What a
 * read or a calculation is keyed to, so it is known to be out of date when the shape changes. Moved
 * from the block planner (`records.ts`, which re-exports it) so the legal review tool keys a case's
 * ground read the same way. DOM- and network-free.
 */
import type { Geometry } from 'geojson'

import { hashKey } from '@/lib/hashKey'

export { hashKey } from '@/lib/hashKey'

export const shapeSignature = (g: Exclude<Geometry, { type: 'GeometryCollection' }>) => {
  const flat = JSON.stringify(g.coordinates)
  return `${g.type}:${flat.length}:${hashKey(flat)}`
}
