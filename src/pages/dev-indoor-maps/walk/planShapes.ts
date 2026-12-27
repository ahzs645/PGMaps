/** Shapes of a building's plan: triangles, the tops of its walls, and what is inside them. No DOM, no map. */
import type { Spot } from './indoorFaces'

export const threes = (list: readonly number[], up: number) =>
  Array.from({ length: list.length / 9 }, (_, i) =>
    [0, 3, 6].map((k): Spot => [list[9 * i + k], list[9 * i + k + 1] + up, list[9 * i + k + 2]]),
  )
/** The tops of the walls, which the drawings cut at one height. */
export const topsOf = (walls: readonly number[]) => threes(walls, 0).filter((shape) => shape.every(([, y]) => y > CUT))
export const CUT = 2.6
const inside = ([a, b, c]: readonly Spot[], x: number, z: number) => {
  const side = (p: Spot, q: Spot) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0])
  const [r, s, t] = [side(a, b), side(b, c), side(c, a)]
  return (r > 0 && s > 0 && t > 0) || (r < 0 && s < 0 && t < 0)
}
/** Tells whether a place is in a wall. */
export function wallsOf(tops: readonly (readonly Spot[])[]) {
  const squares = new Map<number, (readonly Spot[])[]>()
  const key = (i: number, j: number) => i * 10000 + j
  for (const shape of tops) {
    const [[west, east], [north, south]] = [0, 2].map((k) =>
      [Math.min, Math.max].map((of) => Math.floor(of(...shape.map((p) => p[k])))),
    )
    for (let i = west; i <= east; i++)
      for (let j = north; j <= south; j++) squares.set(key(i, j), [...(squares.get(key(i, j)) ?? []), shape])
  }
  const inWall = (x: number, z: number) =>
    !!squares.get(key(Math.floor(x), Math.floor(z)))?.some((shape) => inside(shape, x, z))
  return { inWall }
}
