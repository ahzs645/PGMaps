import type { Frame } from './mapFloors'
import type { XY } from './solids'

/**
 * The ground round what stands partly in it. A floor is drawn over the map, and what stands outdoors once more over the
 * floor. Without the ground there, the wall that holds up a hill showed through the hill, and the end of a ramp as a
 * block. The ground is drawn already, so here it only hides.
 */
export interface Dug {
  at: XY
  /** Metres from its middle that the ground is taken for. */
  reach: number
}

/** Metres between two places. The ground's own cells are half a metre. */
const APART = 0.5
/** It lies this far under the ground, in metres, so that it never covers the foot of a lamp. */
const UNDER = 0.1

const across = ({ reach }: Dug) => 2 * Math.ceil(reach / APART) + 1

/** Where to read the ground: a square of places for each, row by row. */
export function groundPlaces(dug: readonly Dug[]): XY[] {
  return dug.flatMap((own) => {
    const { at } = own
    const count = across(own)
    const lat = APART / 111_250
    const lng = lat / Math.cos((at[1] * Math.PI) / 180)
    return Array.from({ length: count * count }, (_, i): XY => {
      const [column, row] = [i % count, Math.floor(i / count)]
      return [at[0] + (column - (count - 1) / 2) * lng, at[1] + (row - (count - 1) / 2) * lat]
    })
  })
}

/** Six numbers a corner, as the floor's other pieces. `heights` is as `groundPlaces`; zero is ground that is not here yet. */
export function groundOver(
  frame: Pick<Frame, 'locate'>,
  dug: readonly Dug[],
  places: readonly XY[],
  heights: readonly number[],
) {
  const out: number[] = []
  let first = 0
  for (const own of dug) {
    const count = across(own)
    for (let row = 0; row + 1 < count; row++)
      for (let column = 0; column + 1 < count; column++) {
        const a = first + row * count + column
        const square = [a, a + 1, a + count + 1, a, a + count + 1, a + count]
        if (square.some((i) => !heights[i])) continue
        for (const i of square) out.push(...frame.locate(places[i], heights[i] - UNDER), 0, 0, 0)
      }
    first += count * count
  }
  return Float32Array.from(out)
}
