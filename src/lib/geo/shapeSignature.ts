/**
 * A short, stable key for a shape or any text: FNV-1a, and a shape's type, length and hash. What a
 * read or a calculation is keyed to, so it is known to be out of date when the shape changes. Moved
 * from the block planner (`records.ts`, which re-exports it) so the legal review tool keys a case's
 * ground read the same way. DOM- and network-free.
 */
import type { Geometry } from 'geojson'

/** FNV-1a over a string: a short, stable key for "were these the inputs". */
export function hashKey(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

export const shapeSignature = (g: Exclude<Geometry, { type: 'GeometryCollection' }>) => {
  const flat = JSON.stringify(g.coordinates)
  return `${g.type}:${flat.length}:${hashKey(flat)}`
}
