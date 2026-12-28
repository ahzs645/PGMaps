import type { FacilityUse } from './facilityPalette'

// Local drawing review only. These coordinates are not geographic stops.
export type DrawingPoint = [number, number]
export type DrawingRoom = {
  number: string
  name: string
  at: DrawingPoint
  boundary: 'point' | 'single' | 'shared' | 'assumed'
  assumption?: string
}
export type DrawingConnection = {
  id: string
  kind: 'stairs' | 'elevator'
  title: string
  at: DrawingPoint
  reason: string
  to: string
}
export type DrawingCell = {
  at: DrawingPoint
  number?: string
  use: FacilityUse | 'walkway'
  /** Painted segment endpoints in local metres, like the floor treads. */
  markings?: number[]
  yellowMarkings?: number[]
  /** Local millimetres. Triangle indices address the concatenated rings. */
  rings: number[][]
  faces: number[]
}
export type DrawingFloor = {
  connections?: DrawingConnection[]
  id: string
  name: string
  rooms: DrawingRoom[]
  /** Enclosed visitor plan cells, with each ring in millimetres. */
  cells?: DrawingCell[]
  strokes: number[]
  walls: number[]
  /** Desks and counters, like the walls but lower. */
  counters?: number[]
  doors: number[]
  /** Indices into the facility door quads, independent of graph connections. */
  roomDoors?: number[]
  /** Interpreted plan openings. No hinges, arcs or access attributes survive in visitor data. */
  openings?: { span: [number, number, number, number]; betweenRooms: boolean }[]
  stairs: number[]
  treads: number[]
  regions: { room: number; shared: boolean; assumed?: boolean; positions: number[] }[]
  traces: { label: string; points: DrawingPoint[]; rise?: number[] }[]
}
export type DrawingPacket = {
  format: 'reviter-drawing-preview'
  version: 1
  routingEligible: false
  buildings: { code: string; floors: DrawingFloor[] }[]
}

export function readDrawing(packet: DrawingPacket) {
  const vertices = (v: number[], stride: number) =>
    Array.isArray(v) && v.length % stride === 0 && v.every(Number.isFinite)
  const point = (p: DrawingPoint) => vertices(p, 2) && p.length === 2
  if (
    packet.format !== 'reviter-drawing-preview' ||
    packet.version !== 1 ||
    packet.routingEligible !== false ||
    !packet.buildings.length ||
    packet.buildings.some(
      (b) =>
        !b.floors.length ||
        new Set(b.floors.map((f) => f.id)).size !== b.floors.length ||
        b.floors.some(
          (f) =>
            f.connections !== undefined &&
            (!Array.isArray(f.connections) ||
              new Set(f.connections.map((c) => c.id)).size !== f.connections.length ||
              f.connections.some((c) => {
                const target = b.floors.find((t) => t.id === c.to && t !== f)
                const back = target?.connections?.find((v) => v.id === c.id)
                return (
                  !back ||
                  back.to !== f.id ||
                  back.kind !== c.kind ||
                  back.title !== c.title ||
                  !['stairs', 'elevator'].includes(c.kind) ||
                  !point(c.at) ||
                  ![c.title, c.reason, c.id].every((s) => typeof s === 'string' && s.trim())
                )
              })),
        ) ||
        b.floors.some(
          (f) =>
            !f.rooms.length ||
            !f.strokes.length ||
            !vertices(f.strokes, 6) ||
            !vertices(f.treads, 6) ||
            (f.openings !== undefined &&
              (!Array.isArray(f.openings) ||
                f.openings.some(
                  ({ span, betweenRooms }) =>
                    typeof betweenRooms !== 'boolean' ||
                    !vertices(span, 4) ||
                    span.length !== 4 ||
                    (span[0] === span[2] && span[1] === span[3]),
                ))) ||
            ![f.walls, f.doors, f.stairs].every((v) => vertices(v, 9)) ||
            f.rooms.some(
              (r) =>
                !point(r.at) ||
                !r.number ||
                !['point', 'single', 'shared', 'assumed'].includes(r.boundary) ||
                (r.boundary === 'assumed' && (!r.assumption || typeof r.assumption !== 'string')),
            ) ||
            f.regions.some((r) => !f.rooms[r.room] || !vertices(r.positions, 9)) ||
            f.traces.some((t) => t.points.length < 2 || !t.points.every(point)),
        ),
    )
  )
    throw Error('Invalid drawing preview')
  return packet
}

/** A short sill in plan or an upright panel in 3D. Both use the same interpreted span. */
export function openingFaces(floor: DrawingFloor, plan: boolean, betweenRooms: boolean) {
  const faces: number[] = []
  for (const opening of floor.openings ?? []) {
    if (opening.betweenRooms !== betweenRooms) continue
    const [x, z, u, v] = opening.span
    const scale = plan ? 0.065 / Math.hypot(u - x, v - z) : 0
    const dx = (v - z) * scale,
      dz = (x - u) * scale
    const a = [x + dx, plan ? 0.06 : 0, z + dz],
      b = [u + dx, plan ? 0.06 : 0, v + dz]
    const c = [u - dx, plan ? 0.06 : 2.1, v - dz],
      d = [x - dx, plan ? 0.06 : 2.1, z - dz]
    faces.push(...a, ...b, ...c, ...a, ...c, ...d)
  }
  return faces
}
