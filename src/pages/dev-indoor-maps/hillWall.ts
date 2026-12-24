/** The wall of rough blocks that holds up the hill by the Dining Hall's terrace, and the railing down its slope. */
import { bar, placed, type Piece, type RGB, type XY } from './solids'

export interface HillWall {
  id: string
  /** The foot of the wall at its high end, a little out from it. */
  at: XY
  /** The bearing that it runs down the slope. */
  toward: number
  /** Metres from `at` in to its middle line, on the left. */
  back: number
  thick: number
  /** Metres along, and metres to the top there. */
  tops: [number, number][]
}

const BLOCKS: RGB[] = [
  [176, 162, 146],
  [168, 154, 138],
]
const CAP: RGB = [178, 167, 152]
const RAIL: RGB = [96, 84, 74]
/** Metres up one course of blocks. */
const COURSE = 0.2
const HEIGHT = 1.05

export function hillWall(add: Piece, { toward, back, thick, tops }: HillWall, buried: number) {
  const at = placed(toward)
  const length = tops.at(-1)![0]
  const topAt = (along: number) => {
    const i = Math.max(
      1,
      tops.findIndex(([far]) => far >= along),
    )
    const [[a, h], [b, j]] = [tops[i - 1], tops[i]]
    return h + ((j - h) * (along - a)) / (b - a)
  }
  // Each course goes as far as the slope over it lets it, so the top is in steps.
  const highest = tops[0][1]
  for (let up = COURSE, i = 0; up < highest + COURSE; up += COURSE, i++) {
    const top = Math.min(up, highest)
    let end = length
    while (end > 0.4 && topAt(end) < top - COURSE / 2) end -= 0.1
    const under = i ? COURSE : COURSE + buried
    bar(add, at(0, -back, top), at(end, -back, top), thick, under, BLOCKS[i % 2])
    bar(add, at(0, -back, top + 0.01), at(end, -back, top + 0.01), thick, 0.01, CAP)
  }
  const posts = Math.round(length / 1.8)
  for (let i = 0; i <= posts; i++) {
    const along = 0.05 + (i / posts) * (length - 0.1)
    const top = topAt(along) + HEIGHT
    bar(add, at(along - 0.03, -back, top), at(along + 0.03, -back, top), 0.06, HEIGHT + 0.2, RAIL)
    if (!i) continue
    const before = 0.05 + ((i - 1) / posts) * (length - 0.1)
    for (const up of [0.2, 0.37, 0.54, 0.71, 0.88, HEIGHT])
      bar(
        add,
        at(before, -back, topAt(before) + up),
        at(along, -back, topAt(along) + up),
        up === HEIGHT ? 0.06 : 0.035,
        up === HEIGHT ? 0.06 : 0.035,
        RAIL,
      )
  }
}
