/**
 * The covered loading bay of Distribution Services, on the parking side of Building 03: two dock doors with a door and
 * steps between them, a ramp to a third, and a door at the yard's level round the corner. The building's model has only
 * the canopy's roof. `loading-bay.json` has the sizes and `docs/indoor-maps.md` says where they are from. The steps and
 * the ramp themselves are in `outdoor-pieces.json`.
 */
import type { Outline } from './campus'
import bay from './loading-bay.json'

/** Colours in the drawing's own range, which also tell `buildingMaterials.ts` what each part is. */
export const bayColours = {
  wall: 0x758c9c,
  cladding: 0x5e8094,
  frame: 0x305465,
  gate: 0xc3d5dc,
  guard: 0xdeb020,
  deck: 0xd5dedf,
}
type Part = keyof typeof bayColours
type Pair = [number, number]
interface Box {
  part: Part
  /** Metres from the corner: along the building's wall to the south, out to the car park, and above Floor 1. */
  along: Pair
  out: Pair
  up: Pair
  /** The top at the far end of `out`, where that is another. */
  end?: number
}
/** A place in the drawing, so far along the wall and so far out from it. */
export const bayPlace = (along: number, out: number): Pair => [
  bay.corner[0] + bay.along[0] * along + bay.along[1] * out,
  bay.corner[1] + bay.along[1] * along - bay.along[0] * out,
]
/** The level ground in front of the docks: its middle line, from the car park in to the wall, and half its width. */
export const bayYard = () => {
  const { along, out } = bay.yard
  const middle = (along[0] + along[1]) / 2
  return { from: bayPlace(middle, out[0]), to: bayPlace(middle, out[1]), half: (along[1] - along[0]) / 2 }
}
type Corner = [along: number, out: number, up: number]
type Shell = Outline & { common: number; solidEnd: number; hidden?: number }

/** Four corners each, in order. */
function faces() {
  const all: { part: Part; corners: Corner[] }[] = []
  for (const { part, along, out, up, end = up[1] } of bay.boxes as Box[]) {
    const [[a, b], [c, d], [low, high]] = [along, out, up]
    all.push(
      {
        part,
        corners: [
          [a, c, low],
          [b, c, low],
          [b, c, high],
          [a, c, high],
        ],
      },
      {
        part,
        corners: [
          [a, d, low],
          [b, d, low],
          [b, d, end],
          [a, d, end],
        ],
      },
      {
        part,
        corners: [
          [a, c, low],
          [a, d, low],
          [a, d, end],
          [a, c, high],
        ],
      },
      {
        part,
        corners: [
          [b, c, low],
          [b, d, low],
          [b, d, end],
          [b, c, high],
        ],
      },
      {
        part,
        corners: [
          [a, c, high],
          [b, c, high],
          [b, d, end],
          [a, d, end],
        ],
      },
    )
  }
  const { roof, front, edge, up } = bay.canopy
  for (const shape of [roof, [...front, front[2]]])
    all.push({ part: 'deck', corners: shape.map(([a, o]) => [a, o, up[1] - 0.02]) })
  for (let i = 1; i < edge.length; i++) {
    const [[a, c], [b, d]] = [edge[i - 1], edge[i]]
    all.push({
      part: 'cladding',
      corners: [
        [a, c, up[0]],
        [b, d, up[0]],
        [b, d, up[1]],
        [a, c, up[1]],
      ],
    })
  }
  return all
}

/** The building with its loading bay. It goes with the walls that the ground may cover. */
export function withLoadingBay<T extends Shell>(shell: T): T {
  const first = shell.positions.length / 3
  const points: number[] = []
  const tints: number[] = []
  const more: number[] = []
  for (const { part, corners } of faces()) {
    const start = first + points.length / 3
    for (const [a, o, y] of corners) {
      const [x, z] = bayPlace(a, o)
      points.push(x, y, z)
      const colour = bayColours[part]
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
