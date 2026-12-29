import { metresToLine } from './geo'
import type { LonLat } from './types'

/** Links that meet end to side, in twos, and three in a row: one link and two that each meet it. By their places. */
export function linkGroups(lines: LonLat[][], meetMetres: number): number[][] {
  const meet = (a: LonLat[], b: LonLat[]) =>
    [a[0], a.at(-1)!].some((end) => metresToLine(end, b) <= meetMetres) ||
    [b[0], b.at(-1)!].some((end) => metresToLine(end, a) <= meetMetres)
  const pairs = lines.flatMap((a, i) =>
    lines.slice(i + 1).flatMap((b, j): [number, number][] => (meet(a, b) ? [[i, i + 1 + j]] : [])),
  )
  const meets = lines.map((): number[] => [])
  for (const [a, b] of pairs) {
    meets[a].push(b)
    meets[b].push(a)
  }
  const threes = new Map<string, number[]>()
  meets.forEach((near, middle) =>
    near.forEach((a, i) =>
      near.slice(i + 1).forEach((b) => {
        const three = [a, middle, b].sort((x, y) => x - y)
        threes.set(three.join(), three)
      }),
    ),
  )
  return [...pairs, ...threes.values()]
}
