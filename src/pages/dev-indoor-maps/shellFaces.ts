/** Adds what the building's model has not got to its closed shell: the loading bay and the Dining Hall's terrace. */
import type { Outline } from './campus'

export type Shell = Outline & {
  common: number
  solidEnd: number
  hidden?: number
  /** The end of what the ground hides while the building is closed (`rootedWalls`). */
  rooted?: number
  /** The end of what the ground hides while Floor 1 is open. */
  rooms?: number
  walls?: WallPieces
}
/** For each piece of a wall that was cut, by the number of its first corner: the middle of the whole wall in the
 * drawing's metres, and how high that is. The pieces of one wall keep one building and one kind by it. The top of a step in a wall is one too. */
export type WallPieces = ReadonlyMap<number, readonly [x: number, z: number, height: number]>
/** Metres in the drawing: across, up from Floor 1, and to the south. */
export type Spot = [x: number, y: number, z: number]
/** A flat face of four corners in order. The last two may be the same place. */
export interface Face {
  colour: number
  corners: Spot[]
}

/** The faces go with the walls that the ground may cover. */
export function withFaces<T extends Shell>(shell: T, faces: readonly Face[]): T {
  const first = shell.positions.length / 3
  const points: number[] = []
  const tints: number[] = []
  const more: number[] = []
  for (const { colour, corners } of faces) {
    const start = first + points.length / 3
    for (const corner of corners) {
      points.push(...corner)
      tints.push(colour >> 16, (colour >> 8) & 255, colour & 255)
    }
    more.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  const positions = new Float32Array(shell.positions.length + points.length)
  positions.set(shell.positions)
  positions.set(points, shell.positions.length)
  const colors = new Uint8Array(positions.length)
  colors.set(shell.colors)
  colors.set(tints, shell.colors.length)
  const indices = new Uint32Array(shell.indices.length + more.length)
  indices.set(shell.indices.subarray(0, shell.common))
  indices.set(more, shell.common)
  indices.set(shell.indices.subarray(shell.common), shell.common + more.length)
  return {
    ...shell,
    positions,
    colors,
    indices,
    common: shell.common + more.length,
    solidEnd: shell.solidEnd + more.length,
  }
}
