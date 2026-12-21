import { gunzipSync, strFromU8 } from 'fflate'
import packet from './campusPhotoEdges.bin?url&inline'

type Point = [number, number, number]

export interface CampusPhotoEdge {
  kind: 'window' | 'door' | 'railing' | 'corner' | 'roofline'
  /** Revit element, or a negative reference for a combined shell edge. */
  id: number
  a: Point
  b: Point
}

type Row = [CampusPhotoEdge['kind'], number, number, number, number, number, number, number]
let cached: Record<'edges' | 'revit', CampusPhotoEdge[]> | undefined

function decode([kind, id, x, y, z, u, v, w]: Row): CampusPhotoEdge {
  return { kind, id, a: [x / 1000, y / 1000, z / 1000], b: [u / 1000, v / 1000, w / 1000] }
}

/** Prepared with the main visitor shell. The comparison layer only carries
 * the original spans for adjusted openings. Both use local east, up, south
 * coordinates in metres until the active campus fit is applied. */
export function campusPhotoEdges(layer: 'edges' | 'revit' = 'edges'): CampusPhotoEdge[] {
  if (!cached) {
    const bytes = Uint8Array.from(atob(packet.split(',')[1]), (c) => c.charCodeAt(0))
    const { edges, revit }: { edges: Row[]; revit: Row[] } = JSON.parse(strFromU8(gunzipSync(bytes)))
    cached = { edges: edges.map(decode), revit: revit.map(decode) }
  }
  return cached[layer]
}
