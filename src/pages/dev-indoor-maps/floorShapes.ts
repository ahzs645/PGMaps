/**
 * What there is to draw against on a floor: its walls, its doorways and its rooms' outlines, in the drawing's
 * metres, x and z. Read from the drawings that the map shows. No DOM.
 */
import type { IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { plainOutline, type Wall } from './areaDraw'
import type { XZ } from './areaShape'
import { mainOpenings, panelOpenings, type Opening } from './doorOpenings'
import type { DrawingFloor } from './interiorDrawing'
import type { FloorDetails } from './roomAreas'

export interface FloorShapes {
  walls: Wall[]
  openings: Opening[]
  /** `id` is the room's number, where it has one. */
  rooms: { id?: string; ring: XZ[] }[]
}

/** The drawings' colour for the upright side of a wall. */
const WALL_SIDE = 0xa3a3a0

const length = ([a, b]: readonly XZ[]) => Math.hypot(b[0] - a[0], b[1] - a[1])
/** Seen from above, an upright triangle is a line: the face of a wall. Two make each face, and one is kept. */
function addFace(faces: Map<string, Wall>, a: XZ, b: XZ, c: XZ) {
  // Not upright, so the top of a wall.
  if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) > 1e-3) return
  const sides: Wall[] = [
    [a, b],
    [b, c],
    [c, a],
  ]
  const side = sides.reduce((best, line) => (length(line) > length(best) ? line : best))
  if (length(side) < 0.05) return
  const key = side
    .map((end) => end.map((v) => v.toFixed(2)).join())
    .sort()
    .join()
  if (!faces.has(key)) faces.set(key, side)
}
function addFaces(drawing: IndoorDrawing, hidden: ReadonlySet<number>, faces: Map<string, Wall>) {
  const { positions: p, colors, indices } = drawing
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3
    if (((colors[a] << 16) | (colors[a + 1] << 8) | colors[a + 2]) !== WALL_SIDE || hidden.has(i)) continue
    const [x, y, z] = [0, 1, 2].map((k): XZ => [p[indices[i + k] * 3], p[indices[i + k] * 3 + 2]])
    addFace(faces, x, y, z)
  }
}
const outline = (ring: readonly number[]): XZ[] =>
  plainOutline(Array.from({ length: ring.length / 2 }, (_, i): XZ => [ring[2 * i] / 1000, ring[2 * i + 1] / 1000]))

export function mainShapes(drawing: IndoorDrawing & { details?: FloorDetails }): FloorShapes {
  const { details } = drawing
  const walls = new Map<string, Wall>()
  addFaces(drawing, new Set(details?.overhead), walls)
  if (details?.mesh) addFaces(details.mesh, new Set(), walls)
  const rooms = Object.entries(details?.rooms ?? {}).map(([id, [, rings]]) => ({ id, ring: outline(rings[0]) }))
  const cells = (details?.cells ?? []).map(([, , , , rings]) => ({ ring: outline(rings[0]) }))
  return { walls: [...walls.values()], openings: mainOpenings(drawing), rooms: [...rooms, ...cells] }
}

/** The Sport Centre and the lab building, from their own plans. */
export function facilityShapes(floor: DrawingFloor): FloorShapes {
  const walls = new Map<string, Wall>()
  for (let i = 0; i + 8 < floor.walls.length; i += 9) {
    const [a, b, c] = [0, 3, 6].map((k): XZ => [floor.walls[i + k], floor.walls[i + k + 2]])
    addFace(walls, a, b, c)
  }
  return {
    walls: [...walls.values()],
    openings: panelOpenings(floor.doors),
    rooms: (floor.cells ?? []).map(({ number, rings }) => ({ ...(number && { id: number }), ring: outline(rings[0]) })),
  }
}
