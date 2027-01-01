/**
 * What the first-person view is made of: plain triangles in the campus's own metres, x east, y up and z south of the
 * middle of the main drawing, with heights above the sea. Whatever draws them reads only this. No DOM and no map.
 */
import { mercator } from '../mercator'
import type { FoldingGate } from '@/lib/foldingGate/foldingGate'
import type { Frame } from '../mapFloors'
import type { XY } from '../solids'

export interface Part {
  id: string
  /** Three numbers a corner, three corners a triangle. */
  positions: Float32Array
  /** Red, green and blue as on a screen, 0 to 1, for each corner. */
  colours: Float32Array
  /** The kind of ground it is, as `campus-roads.json` names it. */
  ground?: string
  /** The light of each face is already in its colour. */
  lit?: true
  /** Two numbers a corner, metres along and up its face, then its row in `table`. */
  surface?: { values: Float32Array; table: Float32Array }
  /** Seen through this much, 0 to 1. A solid part has none. */
  clear?: number
  /** Only out from one month to another (`outsideGroups.ts`). */
  months?: readonly [number, number]
  /** For each triangle, which seat of a theatre it belongs to. */
  ones?: Uint16Array
  /** Shut doors, which stop nobody. */
  passed?: true
  /** The folding gates that it is the posts or the panes of, in the campus's metres. It has them shut. */
  gates?: readonly FoldingGate[]
}

/** The campus's metres from longitude and latitude, and back. */
export function campusMetres(main: Pick<Frame, 'origin' | 'metre'>) {
  return {
    at: (place: readonly number[]): XY => {
      const [x, y] = mercator([place[0], place[1]])
      return [(x - main.origin[0]) / main.metre, (y - main.origin[1]) / main.metre]
    },
    /** `sceneLayer` vertices, six numbers a corner in `frame`, as a part. */
    part(id: string, vertices: Float32Array, frame: Pick<Frame, 'origin' | 'metre'>, lift = 0): Part {
      const count = vertices.length / 6
      const positions = new Float32Array(count * 3)
      const colours = new Float32Array(count * 3)
      const [x, y] = [0, 1].map((k) => (frame.origin[k] - main.origin[k]) / main.metre)
      for (let i = 0; i < count; i++) {
        positions[3 * i] = x + vertices[6 * i] / main.metre
        positions[3 * i + 1] = vertices[6 * i + 2] / frame.metre + lift
        positions[3 * i + 2] = y + vertices[6 * i + 1] / main.metre
        colours.set(vertices.subarray(6 * i + 3, 6 * i + 6), 3 * i)
      }
      return { id, positions, colours, lit: true }
    },
  }
}
export type CampusMetres = ReturnType<typeof campusMetres>
