/** Apart from `lines.ts`, which brings the whole campus with it and is only for workers. No DOM and no map. */
import { lineList, type LineList } from '@/lib/photoMatching/surfaceLines'
import { covers, type Footprint } from './footprint'
import type { CampusLines, LineLayer } from './lines'

/**
 * The outdoors' lines for someone on a floor: the ground's own go on under its rooms, a hand's breadth below, where
 * nothing would hide them. Only the pieces that leave the rooms stay.
 */
export function pastRooms(lines: CampusLines, rooms: Footprint): CampusLines {
  const past = ({ points: p, ends }: LineList) => {
    const kept: number[][][] = []
    const place = (i: number): number[] => [p[3 * i], p[3 * i + 1], p[3 * i + 2]]
    const under = ([x, , z]: number[]) => covers(rooms, x, z)
    let from = 0
    for (const end of ends) {
      let part: number[][] = []
      for (let i = from + 1; i < end; i++) {
        const [a, b] = [place(i - 1), place(i)]
        if (under(a) && under(b)) {
          kept.push(part)
          part = []
        } else part.push(...(part.length ? [b] : [a, b]))
      }
      kept.push(part)
      from = end
    }
    return lineList(kept)
  }
  const ground: LineLayer[] = ['paths', 'roads', 'crosswalks', 'curbs']
  return { ...lines, ...Object.fromEntries(ground.flatMap((id) => (lines[id] ? [[id, past(lines[id])]] : []))) }
}
